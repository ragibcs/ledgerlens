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

function readHeaderBytes(filePath: string, maxBytes = 4096): Buffer {
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const len = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(len);
    if (len > 0) {
      fs.readSync(fd, buf, 0, len, 0);
    }
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

function sha256FileStream(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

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
    const maxSize = this.config.get<number>('maxFileSizeBytes') || 200 * 1024 * 1024;

    const uploaded: Array<Record<string, unknown>> = [];
    const rejected: Array<{ filename: string; code: string; message: string }> = [];

    for (const file of files) {
      const safeName = sanitizeFilename(file.originalname);
      const cleanupTemp = () => {
        if (file.path && fs.existsSync(file.path)) {
          try {
            fs.unlinkSync(file.path);
          } catch {
            // ignore cleanup errors
          }
        }
      };

      if (file.size > maxSize) {
        cleanupTemp();
        rejected.push({
          filename: safeName,
          code: 'FILE_TOO_LARGE',
          message: `Exceeds size limit of ${Math.round(maxSize / (1024 * 1024))} MB.`,
        });
        continue;
      }

      let detectedMime: string;
      try {
        const header = file.buffer ? file.buffer.subarray(0, 4096) : readHeaderBytes(file.path, 4096);
        // For XLSX ZIP inspection, read full file if small enough (<10MB) else header
        const inspectBuf =
          file.buffer ||
          (header.length >= 4 && header[0] === 0x50 && header[1] === 0x4b && file.size <= 10 * 1024 * 1024
            ? fs.readFileSync(file.path)
            : header);
        detectedMime = detectMimeByMagicBytes(inspectBuf, file.originalname);
      } catch (err) {
        cleanupTemp();
        if (err instanceof InvalidFileTypeError) {
          rejected.push({
            filename: safeName,
            code: 'INVALID_FILE_TYPE',
            message: err.message,
          });
          continue;
        }
        throw err;
      }

      const storedName = `${Date.now()}-${crypto.randomUUID()}-${safeName}`;
      const storedPath = path.join(uploadDir, storedName);
      let sha256: string;

      if (file.path) {
        sha256 = await sha256FileStream(file.path);
        try {
          fs.renameSync(file.path, storedPath);
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code === 'EXDEV') {
            fs.copyFileSync(file.path, storedPath);
            fs.unlinkSync(file.path);
          } else {
            throw err;
          }
        }
      } else {
        sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
        fs.writeFileSync(storedPath, file.buffer);
      }

      const dupCheck = await this.db.query<{ id: string }>(
        'SELECT id FROM documents WHERE sha256 = $1 LIMIT 1',
        [sha256],
      );

      const inserted = await this.db.query<{ id: string }>(
        `INSERT INTO documents (filename, stored_path, mime, sha256, size, status, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, 'queued', $6)
         RETURNING id`,
        [safeName, storedPath, detectedMime, sha256, file.size, userId],
      );
      const documentId = inserted.rows[0].id;
      const jobId = await this.jobsService.enqueueDocument(documentId, { provider, model });

      uploaded.push({
        documentId,
        jobId,
        filename: safeName,
        mime: detectedMime,
        size: file.size,
        sha256,
        duplicateOf: dupCheck.rows[0]?.id ?? null,
        status: 'queued',
      });
    }

    if (uploaded.length === 0 && rejected.length > 0) {
      throw new BadRequestException({
        code: rejected[0].code,
        message: rejected[0].message,
        details: { rejected },
      });
    }

    return { uploaded, rejected };
  }

  async listDocuments(params: {
    status?: string;
    source_type?: string;
    supplier?: string;
    date_from?: string;
    date_to?: string;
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
    if (params.supplier && params.supplier.trim()) {
      where.push(`e.supplier ILIKE $${idx++}`);
      values.push(`%${params.supplier.trim()}%`);
    }
    if (params.date_from) {
      where.push(`e.invoice_date >= $${idx++}::date`);
      values.push(params.date_from);
    }
    if (params.date_to) {
      where.push(`e.invoice_date <= $${idx++}::date`);
      values.push(params.date_to);
    }
    if (params.q && params.q.trim()) {
      where.push(`(d.filename ILIKE $${idx} OR e.supplier ILIKE $${idx} OR e.invoice_no ILIKE $${idx})`);
      values.push(`%${params.q.trim()}%`);
      idx += 1;
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const [countRes, statusCountsRes] = await Promise.all([
      this.db.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM documents d
         LEFT JOIN LATERAL (SELECT supplier, invoice_no, invoice_date FROM extractions WHERE document_id = d.id ORDER BY version DESC, segment_index ASC LIMIT 1) e ON TRUE
         ${whereSql}`,
        values,
      ),
      this.db.query<{ status: string; count: string }>(
        'SELECT status, COUNT(*)::text AS count FROM documents GROUP BY status',
      ),
    ]);

    const statusCounts: Record<string, number> = {
      all: 0,
      needs_review: 0,
      processing: 0,
      queued: 0,
      completed: 0,
      approved: 0,
      rejected: 0,
      failed: 0,
    };
    for (const r of statusCountsRes.rows) {
      const c = Number(r.count);
      statusCounts[r.status] = c;
      statusCounts.all += c;
    }

    values.push(limit, offset);
    const rows = await this.db.query(
      `SELECT d.id, d.filename, d.mime, d.size, d.page_count, d.status, d.source_type,
              d.document_class, d.ocr_used, d.processing_ms, d.error_message, d.uploaded_at,
              e.invoice_no, to_char(e.invoice_date, 'YYYY-MM-DD') AS invoice_date,
              e.supplier, e.customer, e.total::text AS total, e.currency,
              e.needs_review, e.overall_confidence::float AS confidence,
              (SELECT COUNT(*)::int FROM validation_issues vi WHERE vi.extraction_id = e.id AND vi.resolved = FALSE) AS open_issues,
              (SELECT vi.code FROM validation_issues vi WHERE vi.extraction_id = e.id AND vi.resolved = FALSE ORDER BY CASE vi.severity WHEN 'error' THEN 0 ELSE 1 END LIMIT 1) AS top_issue_code
       FROM documents d
       LEFT JOIN LATERAL (
         SELECT * FROM extractions WHERE document_id = d.id AND is_current = TRUE ORDER BY segment_index ASC LIMIT 1
       ) e ON TRUE
       ${whereSql}
       ORDER BY d.uploaded_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      values,
    );

    return {
      items: rows.rows,
      total: Number(countRes.rows[0]?.total || 0),
      statusCounts,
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
    const [pages, events, segments] = await Promise.all([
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
      this.db.query(
        `SELECT id, segment_index, invoice_no, supplier, total::text, currency, needs_review
         FROM extractions WHERE document_id = $1 ORDER BY segment_index ASC, version DESC`,
        [id],
      ),
    ]);

    return {
      document: docRes.rows[0],
      pages: pages.rows,
      history: events.rows,
      segments: segments.rows,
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
    const [counts, pipelineRes, activityRes, recent, needsReviewList, queue, analyticsRes, discrepancyRes] =
      await Promise.all([
        this.db.query<{
          total: string;
          processed: string;
          approved: string;
          needs_review: string;
          failed: string;
          queued: string;
          avg_ms: string | null;
          p95_ms: string | null;
        }>(
          `SELECT
             COUNT(*)::text AS total,
             COUNT(*) FILTER (WHERE status IN ('completed', 'approved'))::text AS processed,
             COUNT(*) FILTER (WHERE status = 'approved')::text AS approved,
             COUNT(*) FILTER (WHERE status = 'needs_review')::text AS needs_review,
             COUNT(*) FILTER (WHERE status = 'failed')::text AS failed,
             COUNT(*) FILTER (WHERE status IN ('queued', 'processing'))::text AS queued,
             ROUND(AVG(processing_ms))::text AS avg_ms,
             ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY processing_ms))::text AS p95_ms
           FROM documents`,
        ),
        this.db.query<{
          ingest: string;
          read: string;
          extract: string;
          validate: string;
          indexed: string;
          index_failed: string;
        }>(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'queued')::text AS ingest,
             COUNT(*) FILTER (WHERE status = 'processing' AND page_count = 0)::text AS read,
             COUNT(*) FILTER (WHERE status = 'processing' AND page_count > 0)::text AS extract,
             COUNT(*) FILTER (WHERE status = 'needs_review')::text AS validate,
             COUNT(*) FILTER (WHERE index_status = 'indexed')::text AS indexed,
             COUNT(*) FILTER (WHERE index_status = 'failed')::text AS index_failed
           FROM documents`,
        ),
        this.db.query(
          `SELECT pe.id, pe.document_id, d.filename, pe.stage, pe.status, pe.duration_ms, pe.error, pe.created_at
           FROM processing_events pe
           JOIN documents d ON d.id = pe.document_id
           ORDER BY pe.created_at DESC
           LIMIT 8`,
        ),
        this.listDocuments({ page: 1, limit: 8 }),
        this.listDocuments({ status: 'needs_review', page: 1, limit: 6 }),
        this.jobsService.getQueueStats(),
        this.db
          .query<{ avg_conf: string | null; clean_count: string; reviewed_count: string }>(
            `SELECT
               ROUND(AVG(overall_confidence)::numeric, 4)::text AS avg_conf,
               COUNT(*) FILTER (WHERE needs_review = FALSE)::text AS clean_count,
               COUNT(*)::text AS reviewed_count
             FROM extractions
             WHERE is_current = TRUE`,
          )
          .catch(() => ({ rows: [] as Array<{ avg_conf: string | null; clean_count: string; reviewed_count: string }> })),
        this.db
          .query<{ code: string; count: string }>(
            `SELECT vi.code, COUNT(*)::text AS count
             FROM validation_issues vi
             JOIN extractions e ON e.id = vi.extraction_id
             WHERE e.is_current = TRUE AND vi.resolved = FALSE
             GROUP BY vi.code
             ORDER BY COUNT(*) DESC
             LIMIT 8`,
          )
          .catch(() => ({ rows: [] as Array<{ code: string; count: string }> })),
      ]);

    const breakdown = (discrepancyRes.rows || []).map((r) => ({
      code: r.code,
      count: Number(r.count || 0),
    }));
    const financialCodes = new Set([
      'TOTAL_MISMATCH',
      'SUBTOTAL_MISMATCH',
      'LINE_TOTAL_MISMATCH',
      'CROSS_DOC_MISMATCH',
    ]);
    const duplicateCodes = new Set(['DUPLICATE_INVOICE', 'DUPLICATE_FILE']);
    const discrepancyCount = breakdown
      .filter((b) => financialCodes.has(b.code))
      .reduce((acc, b) => acc + b.count, 0);
    const duplicateCount = breakdown
      .filter((b) => duplicateCodes.has(b.code))
      .reduce((acc, b) => acc + b.count, 0);

    return {
      counts: {
        total: Number(counts.rows[0]?.total || 0),
        processed: Number(counts.rows[0]?.processed || 0),
        approved: Number(counts.rows[0]?.approved || 0),
        needsReview: Number(counts.rows[0]?.needs_review || 0),
        failed: Number(counts.rows[0]?.failed || 0),
        queued: Number(counts.rows[0]?.queued || 0),
        avgProcessingMs: counts.rows[0]?.avg_ms ? Number(counts.rows[0].avg_ms) : 0,
        p95ProcessingMs: counts.rows[0]?.p95_ms ? Number(counts.rows[0].p95_ms) : 0,
      },
      analytics: {
        avgConfidence: analyticsRes.rows[0]?.avg_conf ? Number(analyticsRes.rows[0].avg_conf) : 0,
        cleanRate:
          Number(analyticsRes.rows[0]?.reviewed_count || 0) > 0
            ? Number(
                (
                  Number(analyticsRes.rows[0]?.clean_count || 0) /
                  Number(analyticsRes.rows[0]?.reviewed_count || 1)
                ).toFixed(4),
              )
            : 0,
        discrepancyCount,
        duplicateCount,
        issueBreakdown: breakdown,
      },
      pipeline: {
        ingest: Number(pipelineRes.rows[0]?.ingest || 0),
        read: Number(pipelineRes.rows[0]?.read || 0),
        extract: Number(pipelineRes.rows[0]?.extract || 0),
        validate: Number(pipelineRes.rows[0]?.validate || 0),
        indexed: Number(pipelineRes.rows[0]?.indexed || 0),
        indexFailed: Number(pipelineRes.rows[0]?.index_failed || 0),
      },
      queue,
      needsReviewDocuments: needsReviewList.items,
      recentDocuments: recent.items,
      recentActivity: activityRes.rows,
    };
  }

  /** LL-S10: Delete document, original file, and Qdrant points with audit log entry. */
  async deleteDocument(id: string, userId: string) {
    const res = await this.db.query<{ stored_path: string; filename: string }>(
      'SELECT stored_path, filename FROM documents WHERE id = $1',
      [id],
    );
    if (res.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    const { stored_path: storedPath, filename } = res.rows[0];

    await this.db.withTransaction(async (client) => {
      await client.query('DELETE FROM documents WHERE id = $1', [id]);
      await client.query(
        `INSERT INTO audit_log (actor_user_id, action, resource_type, resource_id, metadata)
         VALUES ($1, 'document.delete', 'document', $2, $3::jsonb)`,
        [userId, id, JSON.stringify({ filename })],
      );
    });

    if (storedPath && fs.existsSync(storedPath)) {
      try {
        fs.unlinkSync(storedPath);
      } catch {
        // ignore disk unlink error
      }
    }

    // Best-effort Qdrant cleanup
    try {
      const qdrantUrl = this.config.get<string>('qdrantUrl') || 'http://localhost:6333';
      const col = this.config.get<string>('qdrantCollection') || 'ledgerlight_chunks';
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (process.env.QDRANT_API_KEY) headers['api-key'] = process.env.QDRANT_API_KEY;
      await fetch(`${qdrantUrl}/collections/${col}/points/delete?wait=true`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ filter: { must: [{ key: 'document_id', match: { value: id } }] } }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // ignore if Qdrant unavailable
    }

    return { deleted: true, documentId: id };
  }

  /** LL-U06: Safe bulk-approve ONLY clean completed docs (0 open errors, confidence >= threshold). */
  async bulkApproveClean(userId: string, minConfidence = 0.85) {
    const clean = await this.db.query<{ doc_id: string; ext_id: string; version: number }>(
      `SELECT d.id AS doc_id, e.id AS ext_id, e.version
       FROM documents d
       JOIN extractions e ON e.document_id = d.id AND e.is_current = TRUE
       WHERE d.status = 'completed'
         AND e.overall_confidence >= $1
         AND NOT EXISTS (
           SELECT 1 FROM validation_issues vi
           WHERE vi.extraction_id = e.id AND vi.severity = 'error' AND vi.resolved = FALSE
         )
       LIMIT 100`,
      [minConfidence],
    );

    await this.db.withTransaction(async (client) => {
      for (const row of clean.rows) {
        await client.query(`UPDATE documents SET status = 'approved', updated_at = NOW() WHERE id = $1`, [row.doc_id]);
        await client.query(
          `UPDATE extractions SET needs_review = FALSE, approved_by = $2, approved_at = NOW() WHERE id = $1`,
          [row.ext_id, userId],
        );
        await client.query(
          `INSERT INTO approvals (document_id, extraction_id, extraction_version, action, user_id, reason)
           VALUES ($1, $2, $3, 'approved', $4, 'Bulk approved clean document')`,
          [row.doc_id, row.ext_id, row.version, userId],
        );
      }
    });

    return { approvedCount: clean.rows.length, documentIds: clean.rows.map((r) => r.doc_id) };
  }

  /** LL-U06: Export approved extractions as CSV or JSON with CSV formula-injection protection. */
  async exportApproved(format: 'csv' | 'json' = 'csv') {
    const rows = await this.db.query<{
      document_id: string;
      filename: string;
      invoice_no: string | null;
      invoice_date: string | null;
      supplier: string | null;
      customer: string | null;
      subtotal: string | null;
      tax: string | null;
      total: string | null;
      currency: string | null;
    }>(
      `SELECT d.id AS document_id, d.filename, e.invoice_no,
              to_char(e.invoice_date, 'YYYY-MM-DD') AS invoice_date,
              e.supplier, e.customer, e.subtotal::text, e.tax::text, e.total::text, e.currency
       FROM documents d
       JOIN extractions e ON e.document_id = d.id AND e.is_current = TRUE
       WHERE d.status = 'approved'
       ORDER BY d.uploaded_at DESC
       LIMIT 5000`,
    );

    if (format === 'json') {
      return { contentType: 'application/json', body: JSON.stringify(rows.rows, null, 2) };
    }

    const escapeCsvCell = (val: string | null): string => {
      const s = val ?? '';
      // Prevent CSV formula injection (=, +, -, @, tab, CR)
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const header = 'document_id,filename,invoice_no,invoice_date,supplier,customer,subtotal,tax,total,currency';
    const lines = rows.rows.map((r) =>
      [
        r.document_id,
        r.filename,
        r.invoice_no,
        r.invoice_date,
        r.supplier,
        r.customer,
        r.subtotal,
        r.tax,
        r.total,
        r.currency,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
    return { contentType: 'text/csv; charset=utf-8', body: [header, ...lines].join('\n') };
  }
}
