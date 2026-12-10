import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { ValidationService } from '../validation/validation.service';
import { ExtractionInput } from '../validation/validation.types';
import { PatchExtractionDto } from './extraction.dto';

interface ExtractionRow {
  id: string;
  document_id: string;
  segment_index: number;
  invoice_no: string | null;
  invoice_date: string | null;
  supplier: string | null;
  customer: string | null;
  subtotal: string | null;
  tax: string | null;
  total: string | null;
  currency: string | null;
  raw_json: Record<string, { value?: string | null; confidence?: number; source?: string | null }>;
  field_confidence: Record<string, number>;
  source_snippets: Record<string, string | null>;
  overall_confidence: string;
  llm_provider: string | null;
  llm_model: string | null;
  needs_review: boolean;
  version: number;
  updated_at: string;
}

@Injectable()
export class ExtractionService {
  constructor(
    private readonly db: DatabaseService,
    private readonly validationService: ValidationService,
  ) {}

  async getByDocumentId(documentId: string, segmentIndex = 0) {
    const res = await this.db.query<ExtractionRow>(
      `SELECT id, document_id, segment_index, invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              supplier, customer, subtotal::text, tax::text, total::text, currency,
              raw_json, field_confidence, source_snippets, overall_confidence::text,
              llm_provider, llm_model, needs_review, version, updated_at
       FROM extractions
       WHERE document_id = $1 AND segment_index = $2
       ORDER BY version DESC, created_at DESC
       LIMIT 1`,
      [documentId, segmentIndex],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'Extraction not ready yet.' });
    }

    const [items, issues, corrections] = await Promise.all([
      this.db.query(
        `SELECT id, line_order, description, qty::text AS quantity, unit_price::text, amount::text, confidence::float
         FROM line_items WHERE extraction_id = $1 ORDER BY line_order ASC`,
        [row.id],
      ),
      this.db.query(
        `SELECT id, code, severity, field, message, details, resolved, created_at
         FROM validation_issues WHERE extraction_id = $1
         ORDER BY CASE severity WHEN 'error' THEN 0 ELSE 1 END, created_at ASC`,
        [row.id],
      ),
      this.db.query(
        `SELECT c.id, c.field, c.old_value, c.new_value, c.reason, c.created_at,
                u.email AS user_email, u.full_name AS user_name
         FROM corrections c
         LEFT JOIN users u ON u.id = c.user_id
         WHERE c.extraction_id = $1
         ORDER BY c.created_at DESC`,
        [row.id],
      ),
    ]);

    const conf = row.field_confidence || {};
    const src = row.source_snippets || {};
    const raw = row.raw_json || {};

    // Preserve raw invalid values (e.g. non-ISO date or non-3-char currency) if SQL column was coerced to null
    const valOrRaw = (colVal: string | null, rawKey: string) => colVal ?? raw[rawKey]?.value ?? null;

    return {
      id: row.id,
      documentId: row.document_id,
      segmentIndex: row.segment_index,
      version: row.version,
      needsReview: row.needs_review,
      overallConfidence: Number(row.overall_confidence),
      llmProvider: row.llm_provider,
      llmModel: row.llm_model,
      updatedAt: row.updated_at,
      fields: {
        invoice_number: { value: valOrRaw(row.invoice_no, 'invoice_number'), confidence: conf.invoice_number ?? 0, source: src.invoice_number ?? null },
        invoice_date: { value: valOrRaw(row.invoice_date, 'invoice_date'), confidence: conf.invoice_date ?? 0, source: src.invoice_date ?? null },
        supplier_name: { value: valOrRaw(row.supplier, 'supplier_name'), confidence: conf.supplier_name ?? 0, source: src.supplier_name ?? null },
        customer_name: { value: valOrRaw(row.customer, 'customer_name'), confidence: conf.customer_name ?? 0, source: src.customer_name ?? null },
        subtotal: { value: valOrRaw(row.subtotal, 'subtotal'), confidence: conf.subtotal ?? 0, source: src.subtotal ?? null },
        tax: { value: valOrRaw(row.tax, 'tax'), confidence: conf.tax ?? 0, source: src.tax ?? null },
        total: { value: valOrRaw(row.total, 'total'), confidence: conf.total ?? 0, source: src.total ?? null },
        currency: { value: valOrRaw(row.currency, 'currency'), confidence: conf.currency ?? 0, source: src.currency ?? null },
      },
      lineItems: items.rows,
      validationIssues: issues.rows,
      corrections: corrections.rows,
    };
  }

  async patchExtraction(documentId: string, dto: PatchExtractionDto, userId: string, segmentIndex = 0) {
    const docRes = await this.db.query<{ sha256: string }>('SELECT sha256 FROM documents WHERE id = $1', [documentId]);
    if (docRes.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    const sha256 = docRes.rows[0].sha256;

    const currentRes = await this.db.query<ExtractionRow>(
      `SELECT id, segment_index, invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              supplier, customer, subtotal::text, tax::text, total::text, currency,
              raw_json, field_confidence, source_snippets, version
       FROM extractions WHERE document_id = $1 AND segment_index = $2 ORDER BY version DESC LIMIT 1`,
      [documentId, segmentIndex],
    );
    const current = currentRes.rows[0];
    if (!current) {
      throw new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'No extraction to update.' });
    }

    const updatedRaw = { ...(current.raw_json || {}) };
    const updatedConf = { ...(current.field_confidence || {}) };

    const fieldMap: Array<{ dtoKey: keyof PatchExtractionDto; col: string; oldVal: string | null }> = [
      { dtoKey: 'invoice_number', col: 'invoice_no', oldVal: current.invoice_no ?? updatedRaw.invoice_number?.value ?? null },
      { dtoKey: 'invoice_date', col: 'invoice_date', oldVal: current.invoice_date ?? updatedRaw.invoice_date?.value ?? null },
      { dtoKey: 'supplier_name', col: 'supplier', oldVal: current.supplier ?? updatedRaw.supplier_name?.value ?? null },
      { dtoKey: 'customer_name', col: 'customer', oldVal: current.customer ?? updatedRaw.customer_name?.value ?? null },
      { dtoKey: 'subtotal', col: 'subtotal', oldVal: current.subtotal ?? updatedRaw.subtotal?.value ?? null },
      { dtoKey: 'tax', col: 'tax', oldVal: current.tax ?? updatedRaw.tax?.value ?? null },
      { dtoKey: 'total', col: 'total', oldVal: current.total ?? updatedRaw.total?.value ?? null },
      { dtoKey: 'currency', col: 'currency', oldVal: current.currency ?? updatedRaw.currency?.value ?? null },
    ];

    const safeNum = (v: string | null) => (v && /^-?\d+(\.\d+)?$/.test(v) ? v : null);
    const safeDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    const safeCur = (v: string | null) => (v && v.trim().length === 3 ? v.trim().toUpperCase() : null);

    await this.db.withTransaction(async (client) => {
      const sets: string[] = ['version = version + 1', 'updated_at = NOW()'];
      const params: unknown[] = [current.id];
      let pIdx = 2;

      for (const { dtoKey, col, oldVal } of fieldMap) {
        if (dto[dtoKey] !== undefined) {
          const newVal = dto[dtoKey] as string | null;
          if (String(oldVal ?? '') !== String(newVal ?? '')) {
            await client.query(
              `INSERT INTO corrections (extraction_id, field, old_value, new_value, reason, user_id)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [current.id, dtoKey, oldVal, newVal, dto.reason || 'Manual reviewer edit', userId],
            );
            updatedConf[dtoKey] = 1.0;
          }
          updatedRaw[dtoKey] = {
            ...(updatedRaw[dtoKey] || {}),
            value: newVal,
            confidence: 1.0,
          };

          if (col === 'subtotal' || col === 'tax' || col === 'total') {
            sets.push(`${col} = $${pIdx}::numeric`);
            params.push(safeNum(newVal));
          } else if (col === 'invoice_date') {
            sets.push(`${col} = $${pIdx}::date`);
            params.push(safeDate(newVal));
          } else if (col === 'currency') {
            sets.push(`${col} = $${pIdx}`);
            params.push(safeCur(newVal));
          } else {
            sets.push(`${col} = $${pIdx}`);
            params.push(newVal);
          }
          pIdx += 1;
        }
      }

      sets.push(`field_confidence = $${pIdx++}::jsonb`);
      params.push(JSON.stringify(updatedConf));
      sets.push(`raw_json = $${pIdx++}::jsonb`);
      params.push(JSON.stringify(updatedRaw));

      await client.query(`UPDATE extractions SET ${sets.join(', ')} WHERE id = $1`, params);

      if (dto.line_items) {
        await client.query('DELETE FROM line_items WHERE extraction_id = $1', [current.id]);
        for (let i = 0; i < dto.line_items.length; i++) {
          const it = dto.line_items[i];
          await client.query(
            `INSERT INTO line_items (extraction_id, line_order, description, qty, unit_price, amount, confidence)
             VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6::numeric, 1.0)`,
            [
              current.id,
              i,
              it.description ?? null,
              safeNum(it.quantity ?? null),
              safeNum(it.unit_price ?? null),
              safeNum(it.amount ?? null),
            ],
          );
        }
      }
    });

    const refreshed = await this.getByDocumentId(documentId, segmentIndex);
    const input: ExtractionInput = {
      invoice_number: refreshed.fields.invoice_number,
      invoice_date: refreshed.fields.invoice_date,
      supplier_name: refreshed.fields.supplier_name,
      customer_name: refreshed.fields.customer_name,
      subtotal: refreshed.fields.subtotal,
      tax: refreshed.fields.tax,
      total: refreshed.fields.total,
      currency: refreshed.fields.currency,
      line_items: refreshed.lineItems.map((li: Record<string, unknown>) => ({
        description: (li.description as string) ?? null,
        quantity: (li.quantity as string) ?? null,
        unit_price: (li.unit_price as string) ?? null,
        amount: (li.amount as string) ?? null,
        confidence: Number(li.confidence ?? 1),
      })),
    };

    const valResult = await this.validationService.validateAndPersist(documentId, current.id, sha256, input);
    await this.db.query(
      `UPDATE documents SET status = $2, updated_at = NOW() WHERE id = $1`,
      [documentId, valResult.needsReview ? 'needs_review' : 'completed'],
    );

    return this.getByDocumentId(documentId, segmentIndex);
  }

  async approveDocument(documentId: string, userId: string) {
    const ext = await this.db.query<{ id: string }>(
      'SELECT id FROM extractions WHERE document_id = $1 ORDER BY version DESC LIMIT 1',
      [documentId],
    );
    if (ext.rowCount === 0) {
      throw new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'No extraction found to approve.' });
    }
    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE extractions SET needs_review = FALSE, approved_by = $2, approved_at = NOW(), updated_at = NOW()
         WHERE document_id = $1`,
        [documentId, userId],
      );
      await client.query(
        `UPDATE validation_issues SET resolved = TRUE, resolved_by = $2, resolved_at = NOW()
         WHERE extraction_id IN (SELECT id FROM extractions WHERE document_id = $1)`,
        [documentId, userId],
      );
      await client.query(`UPDATE documents SET status = 'approved', updated_at = NOW() WHERE id = $1`, [documentId]);
    });

    const next = await this.db.query<{ id: string }>(
      `SELECT id FROM documents WHERE status = 'needs_review' AND id <> $1 ORDER BY uploaded_at ASC LIMIT 1`,
      [documentId],
    );

    return { documentId, status: 'approved', nextReviewId: next.rows[0]?.id ?? null };
  }

  async rejectDocument(documentId: string, userId: string, reason?: string) {
    const doc = await this.db.query('SELECT id FROM documents WHERE id = $1', [documentId]);
    if (doc.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE documents SET status = 'rejected', error_message = COALESCE($2, error_message), updated_at = NOW()
         WHERE id = $1`,
        [documentId, reason || 'Rejected by reviewer'],
      );
      await client.query(
        `INSERT INTO processing_events (document_id, stage, status, error, metadata)
         VALUES ($1, 'review', 'completed', $2, $3::jsonb)`,
        [documentId, reason || 'Rejected by reviewer', JSON.stringify({ rejected_by: userId })],
      );
    });
    return { documentId, status: 'rejected' };
  }
}
