import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  InvalidFileTypeError,
  detectMimeByMagicBytes,
  sanitizeFilename,
} from '../../common/utils/magic-bytes.util';
import { DatabaseService } from '../../database/database.service';
import { JobsService } from '../jobs/jobs.service';

@Injectable()
export class DocumentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
    private readonly jobsService: JobsService,
  ) {}

  async uploadDocuments(
    files: Express.Multer.File[],
    userId: string,
    provider?: string,
    model?: string,
  ) {
    if (!files || files.length === 0) {
      throw new BadRequestException({ code: 'NO_FILES', message: 'At least one file is required.' });
    }

    const uploadDir = path.resolve(this.config.get<string>('uploadDir') || './storage/uploads');
    fs.mkdirSync(uploadDir, { recursive: true });
    const maxSize = this.config.get<number>('maxFileSizeBytes') || 50 * 1024 * 1024;

    const results = [];

    for (const file of files) {
      if (file.size > maxSize) {
        throw new BadRequestException({
          code: 'FILE_TOO_LARGE',
          message: `File '${sanitizeFilename(file.originalname)}' exceeds size limit.`,
          details: { maxBytes: maxSize, actualBytes: file.size },
        });
      }

      let detectedMime: string;
      try {
        detectedMime = detectMimeByMagicBytes(file.buffer, file.originalname);
      } catch (err) {
        if (err instanceof InvalidFileTypeError) {
          throw new BadRequestException({
            code: 'INVALID_FILE_TYPE',
            message: err.message,
            details: { filename: sanitizeFilename(file.originalname) },
          });
        }
        throw err;
      }

      const safeName = sanitizeFilename(file.originalname);
      const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
      const storedName = `${Date.now()}-${crypto.randomUUID()}-${safeName}`;
      const storedPath = path.join(uploadDir, storedName);
      fs.writeFileSync(storedPath, file.buffer);

      const inserted = await this.db.query<{ id: string }>(
        `INSERT INTO documents (filename, stored_path, mime, sha256, size, status, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, 'queued', $6)
         RETURNING id`,
        [safeName, storedPath, detectedMime, sha256, file.size, userId],
      );
      const documentId = inserted.rows[0].id;
      const jobId = await this.jobsService.enqueueDocument(documentId, { provider, model });

      results.push({
        documentId,
        jobId,
        filename: safeName,
        mime: detectedMime,
        size: file.size,
        sha256,
        status: 'queued',
      });
    }

    return { uploaded: results };
  }

  async listDocuments(params: {
    status?: string;
    source_type?: string;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(Number(params.page) || 1, 1);
    const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 100);
    const offset = (page - 1) * limit;

    const where: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (params.status && params.status !== 'all') {
      where.push(`d.status = $${idx++}`);
      values.push(params.status);
    }
    if (params.source_type && params.source_type !== 'all') {
      where.push(`d.source_type = $${idx++}`);
      values.push(params.source_type);
    }
    if (params.q && params.q.trim()) {
      where.push(`(d.filename ILIKE $${idx} OR e.supplier ILIKE $${idx} OR e.invoice_no ILIKE $${idx})`);
      values.push(`%${params.q.trim()}%`);
      idx += 1;
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRes = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM documents d
       LEFT JOIN LATERAL (SELECT supplier, invoice_no FROM extractions WHERE document_id = d.id ORDER BY version DESC LIMIT 1) e ON TRUE
       ${whereSql}`,
      values,
    );

    values.push(limit, offset);
    const rows = await this.db.query(
      `SELECT d.id, d.filename, d.mime, d.size, d.page_count, d.status, d.source_type,
              d.document_class, d.ocr_used, d.processing_ms, d.error_message, d.uploaded_at,
              e.invoice_no, to_char(e.invoice_date, 'YYYY-MM-DD') AS invoice_date,
              e.supplier, e.customer, e.total::text AS total, e.currency,
              e.needs_review, e.overall_confidence::float AS confidence,
              (SELECT COUNT(*)::int FROM validation_issues vi WHERE vi.extraction_id = e.id AND vi.resolved = FALSE) AS open_issues
       FROM documents d
       LEFT JOIN LATERAL (
         SELECT * FROM extractions WHERE document_id = d.id ORDER BY version DESC LIMIT 1
       ) e ON TRUE
       ${whereSql}
       ORDER BY d.uploaded_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      values,
    );

    return {
      items: rows.rows,
      total: Number(countRes.rows[0]?.total || 0),
      page,
      limit,
    };
  }

  async getDocumentDetail(id: string) {
    const docRes = await this.db.query(
      `SELECT id, filename, mime, sha256, size, page_count, status, source_type,
              document_class, ocr_used, processing_ms, error_message, last_job_id,
              uploaded_at, updated_at
       FROM documents WHERE id = $1`,
      [id],
    );
    if (docRes.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    const [pages, events] = await Promise.all([
      this.db.query(
        `SELECT page_no, text, ocr_used, ocr_confidence::float, sheet_name, metadata
         FROM document_pages WHERE document_id = $1 ORDER BY page_no ASC`,
        [id],
      ),
      this.db.query(
        `SELECT id, job_id, stage, status, duration_ms, error, metadata, created_at
         FROM processing_events WHERE document_id = $1 ORDER BY created_at DESC`,
        [id],
      ),
    ]);

    return {
      document: docRes.rows[0],
      pages: pages.rows,
      history: events.rows,
    };
  }

  async getDocumentFilePath(id: string): Promise<{ storedPath: string; filename: string; mime: string }> {
    const res = await this.db.query<{ stored_path: string; filename: string; mime: string }>(
      'SELECT stored_path, filename, mime FROM documents WHERE id = $1',
      [id],
    );
    if (res.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    return {
      storedPath: res.rows[0].stored_path,
      filename: res.rows[0].filename,
      mime: res.rows[0].mime,
    };
  }

  async getDashboardSummary() {
    const counts = await this.db.query<{
      total: string;
      processed: string;
      needs_review: string;
      failed: string;
      queued: string;
      avg_ms: string | null;
    }>(
      `SELECT
         COUNT(*)::text AS total,
         COUNT(*) FILTER (WHERE status IN ('completed', 'approved'))::text AS processed,
         COUNT(*) FILTER (WHERE status = 'needs_review')::text AS needs_review,
         COUNT(*) FILTER (WHERE status = 'failed')::text AS failed,
         COUNT(*) FILTER (WHERE status IN ('queued', 'processing'))::text AS queued,
         ROUND(AVG(processing_ms))::text AS avg_ms
       FROM documents`,
    );
    const recent = await this.listDocuments({ page: 1, limit: 8 });
    const queue = await this.jobsService.getQueueStats();

    return {
      counts: {
        total: Number(counts.rows[0]?.total || 0),
        processed: Number(counts.rows[0]?.processed || 0),
        needsReview: Number(counts.rows[0]?.needs_review || 0),
        failed: Number(counts.rows[0]?.failed || 0),
        queued: Number(counts.rows[0]?.queued || 0),
        avgProcessingMs: counts.rows[0]?.avg_ms ? Number(counts.rows[0].avg_ms) : 0,
      },
      queue,
      recentDocuments: recent.items,
    };
  }
}
