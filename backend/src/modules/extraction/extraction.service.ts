import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';
import { assertValidTransition, DocumentStatus } from '../documents/document-state.machine';
import { ValidationService } from '../validation/validation.service';
import { ExtractionInput } from '../validation/validation.types';
import { ApproveDocumentDto, PatchExtractionDto, RejectDocumentDto } from './extraction.dto';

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
  raw_json: Record<
    string,
    { value?: string | null; confidence?: number | null; source?: string | null; editedBy?: string | null; editedAt?: string | null }
  >;
  field_confidence: Record<string, number | null>;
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
       WHERE document_id = $1 AND segment_index = $2 AND is_current = TRUE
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
         JOIN extractions ex ON ex.id = c.extraction_id
         LEFT JOIN users u ON u.id = c.user_id
         WHERE ex.document_id = $1 AND ex.segment_index = $2
         ORDER BY c.created_at DESC`,
        [documentId, segmentIndex],
      ),
    ]);

    const conf = row.field_confidence || {};
    const src = row.source_snippets || {};
    const raw = row.raw_json || {};
    const valOrRaw = (colVal: string | null, rawKey: string) => colVal ?? raw[rawKey]?.value ?? null;
    const confVal = (k: string): number | null => (conf[k] === undefined ? 0 : conf[k]);
    const fieldPayload = (colVal: string | null, k: string) => ({
      value: valOrRaw(colVal, k),
      confidence: confVal(k),
      source: src[k] ?? null,
      editedBy: raw[k]?.editedBy ?? null,
      editedAt: raw[k]?.editedAt ?? null,
    });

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
        invoice_number: fieldPayload(row.invoice_no, 'invoice_number'),
        invoice_date: fieldPayload(row.invoice_date, 'invoice_date'),
        due_date: fieldPayload(null, 'due_date'),
        supplier_name: fieldPayload(row.supplier, 'supplier_name'),
        supplier_address: fieldPayload(null, 'supplier_address'),
        customer_name: fieldPayload(row.customer, 'customer_name'),
        customer_address: fieldPayload(null, 'customer_address'),
        subtotal: fieldPayload(row.subtotal, 'subtotal'),
        discount: fieldPayload(null, 'discount'),
        tax: fieldPayload(row.tax, 'tax'),
        total: fieldPayload(row.total, 'total'),
        currency: fieldPayload(row.currency, 'currency'),
        payment_info: fieldPayload(null, 'payment_info'),
      },
      lineItems: items.rows,
      validationIssues: issues.rows,
      corrections: corrections.rows,
    };
  }

  async listVersions(documentId: string, segmentIndex = 0) {
    const res = await this.db.query(
      `SELECT id, version, is_current, invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              supplier, customer, subtotal::text, tax::text, total::text, currency,
              overall_confidence::float AS overall_confidence, llm_provider, llm_model,
              edited_by, edited_at, created_at
       FROM extractions
       WHERE document_id = $1 AND segment_index = $2
       ORDER BY version DESC`,
      [documentId, segmentIndex],
    );
    return { documentId, segmentIndex, versions: res.rows };
  }

  async restoreVersion(documentId: string, targetVersion: number, userId: string, segmentIndex = 0) {
    const docRes = await this.db.query<{ sha256: string }>('SELECT sha256 FROM documents WHERE id = $1', [documentId]);
    if (docRes.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    const sha256 = docRes.rows[0].sha256;

    const targetRes = await this.db.query<ExtractionRow>(
      `SELECT id, document_id, segment_index, invoice_no, to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date,
              supplier, customer, subtotal::text, tax::text, total::text, currency,
              raw_json, field_confidence, source_snippets, overall_confidence::text,
              llm_provider, llm_model, needs_review, version, updated_at
       FROM extractions
       WHERE document_id = $1 AND segment_index = $2 AND version = $3
       LIMIT 1`,
      [documentId, segmentIndex, targetVersion],
    );
    const target = targetRes.rows[0];
    if (!target) {
      throw new NotFoundException({
        code: 'VERSION_NOT_FOUND',
        message: `Extraction version v${targetVersion} not found.`,
      });
    }

    const currentRes = await this.db.query<{ id: string; version: number }>(
      `SELECT id, version FROM extractions
       WHERE document_id = $1 AND segment_index = $2 AND is_current = TRUE
       ORDER BY version DESC LIMIT 1`,
      [documentId, segmentIndex],
    );
    const current = currentRes.rows[0];
    const nextVersion = (current?.version ?? target.version) + 1;

    const targetItems = await this.db.query<{
      description: string | null;
      quantity: string | null;
      unit_price: string | null;
      amount: string | null;
      confidence: number;
    }>(
      `SELECT description, qty::text AS quantity, unit_price::text, amount::text, confidence::float
       FROM line_items WHERE extraction_id = $1 ORDER BY line_order ASC`,
      [target.id],
    );

    const newExtractionId = await this.db.withTransaction(async (client) => {
      if (current) {
        await client.query(`UPDATE extractions SET is_current = FALSE, updated_at = NOW() WHERE id = $1`, [current.id]);
      }
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO extractions (
           document_id, segment_index, is_current, version, invoice_no, invoice_date, supplier, customer,
           subtotal, tax, total, currency, raw_json, field_confidence, source_snippets,
           llm_provider, llm_model, edited_by, edited_at
         ) VALUES (
           $1, $2, TRUE, $3, $4, $5::date, $6, $7,
           $8::numeric, $9::numeric, $10::numeric, $11, $12::jsonb, $13::jsonb, $14::jsonb,
           $15, $16, $17, NOW()
         ) RETURNING id`,
        [
          documentId,
          segmentIndex,
          nextVersion,
          target.invoice_no,
          target.invoice_date,
          target.supplier,
          target.customer,
          target.subtotal,
          target.tax,
          target.total,
          target.currency,
          JSON.stringify(target.raw_json || {}),
          JSON.stringify(target.field_confidence || {}),
          JSON.stringify(target.source_snippets || {}),
          target.llm_provider,
          target.llm_model,
          userId,
        ],
      );
      const newId = inserted.rows[0].id;
      for (let i = 0; i < targetItems.rows.length; i++) {
        const it = targetItems.rows[i];
        await client.query(
          `INSERT INTO line_items (extraction_id, line_order, description, qty, unit_price, amount, confidence)
           VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6::numeric, $7)`,
          [newId, i, it.description, it.quantity, it.unit_price, it.amount, it.confidence ?? 0],
        );
      }
      await client.query(
        `INSERT INTO corrections (extraction_id, field, old_value, new_value, reason, user_id)
         VALUES ($1, 'version', $2, $3, $4, $5)`,
        [newId, `v${current?.version ?? 1}`, `v${targetVersion}`, `Restored extraction to v${targetVersion}`, userId],
      );
      return newId;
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
        confidence: Number(li.confidence ?? 0),
      })),
    };
    const valResult = await this.validationService.validateAndPersist(documentId, newExtractionId, sha256, input);
    await this.db.query(`UPDATE documents SET status = $2, updated_at = NOW() WHERE id = $1`, [
      documentId,
      valResult.needsReview ? 'needs_review' : 'completed',
    ]);
    return this.getByDocumentId(documentId, segmentIndex);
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
              raw_json, field_confidence, source_snippets, llm_provider, llm_model, version
       FROM extractions WHERE document_id = $1 AND segment_index = $2 AND is_current = TRUE
       ORDER BY version DESC LIMIT 1`,
      [documentId, segmentIndex],
    );
    const current = currentRes.rows[0];
    if (!current) {
      throw new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'No extraction to update.' });
    }

    // LL-D04: Optimistic concurrency check
    if (dto.expectedVersion !== undefined && dto.expectedVersion !== current.version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: `Extraction was modified by another reviewer (expected v${dto.expectedVersion}, current v${current.version}). Reload before saving.`,
        details: { expectedVersion: dto.expectedVersion, currentVersion: current.version },
      });
    }

    const updatedRaw = { ...(current.raw_json || {}) };
    const updatedConf: Record<string, number | null> = { ...(current.field_confidence || {}) };
    const updatedSrc: Record<string, string | null> = { ...(current.source_snippets || {}) };
    const nowIso = new Date().toISOString();

    const nextCols: Record<string, string | null> = {
      invoice_no: current.invoice_no,
      invoice_date: current.invoice_date,
      supplier: current.supplier,
      customer: current.customer,
      subtotal: current.subtotal,
      tax: current.tax,
      total: current.total,
      currency: current.currency,
    };

    const fieldMap: Array<{ dtoKey: keyof PatchExtractionDto; col?: string; oldVal: string | null }> = [
      { dtoKey: 'invoice_number', col: 'invoice_no', oldVal: current.invoice_no ?? updatedRaw.invoice_number?.value ?? null },
      { dtoKey: 'invoice_date', col: 'invoice_date', oldVal: current.invoice_date ?? updatedRaw.invoice_date?.value ?? null },
      { dtoKey: 'due_date', oldVal: updatedRaw.due_date?.value ?? null },
      { dtoKey: 'supplier_name', col: 'supplier', oldVal: current.supplier ?? updatedRaw.supplier_name?.value ?? null },
      { dtoKey: 'supplier_address', oldVal: updatedRaw.supplier_address?.value ?? null },
      { dtoKey: 'customer_name', col: 'customer', oldVal: current.customer ?? updatedRaw.customer_name?.value ?? null },
      { dtoKey: 'customer_address', oldVal: updatedRaw.customer_address?.value ?? null },
      { dtoKey: 'subtotal', col: 'subtotal', oldVal: current.subtotal ?? updatedRaw.subtotal?.value ?? null },
      { dtoKey: 'discount', oldVal: updatedRaw.discount?.value ?? null },
      { dtoKey: 'tax', col: 'tax', oldVal: current.tax ?? updatedRaw.tax?.value ?? null },
      { dtoKey: 'total', col: 'total', oldVal: current.total ?? updatedRaw.total?.value ?? null },
      { dtoKey: 'currency', col: 'currency', oldVal: current.currency ?? updatedRaw.currency?.value ?? null },
      { dtoKey: 'payment_info', oldVal: updatedRaw.payment_info?.value ?? null },
    ];

    const changedFields: Array<{ dtoKey: string; oldVal: string | null; newVal: string | null }> = [];
    for (const { dtoKey, col, oldVal } of fieldMap) {
      if (dto[dtoKey] === undefined) continue;
      const newVal = dto[dtoKey] as string | null;
      if (String(oldVal ?? '') === String(newVal ?? '')) {
        continue;
      }
      changedFields.push({ dtoKey, oldVal, newVal });
      // LL-N10: Clear stale source pin & inflated confidence on human edit; record editedBy/editedAt
      updatedConf[dtoKey] = null;
      updatedSrc[dtoKey] = null;
      updatedRaw[dtoKey] = {
        value: newVal,
        confidence: null,
        source: null,
        editedBy: userId,
        editedAt: nowIso,
      };
      if (col) {
        nextCols[col] = col === 'currency' ? (newVal ? newVal.toUpperCase() : null) : newVal;
      }
    }

    if (changedFields.length === 0 && !dto.line_items) {
      return this.getByDocumentId(documentId, segmentIndex);
    }

    const prevItems = !dto.line_items
      ? (
          await this.db.query<{
            description: string | null;
            quantity: string | null;
            unit_price: string | null;
            amount: string | null;
            confidence: number;
          }>(
            `SELECT description, qty::text AS quantity, unit_price::text, amount::text, confidence::float
             FROM line_items WHERE extraction_id = $1 ORDER BY line_order ASC`,
            [current.id],
          )
        ).rows
      : [];

    // LL-N11: Append-only extraction versions (supersede current row, insert version + 1)
    const newExtractionId = await this.db.withTransaction(async (client) => {
      await client.query(`UPDATE extractions SET is_current = FALSE, updated_at = NOW() WHERE id = $1`, [current.id]);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO extractions (
           document_id, segment_index, is_current, version, invoice_no, invoice_date, supplier, customer,
           subtotal, tax, total, currency, raw_json, field_confidence, source_snippets,
           llm_provider, llm_model, edited_by, edited_at
         ) VALUES (
           $1, $2, TRUE, $3, $4, $5::date, $6, $7,
           $8::numeric, $9::numeric, $10::numeric, $11, $12::jsonb, $13::jsonb, $14::jsonb,
           $15, $16, $17, NOW()
         ) RETURNING id`,
        [
          documentId,
          segmentIndex,
          current.version + 1,
          nextCols.invoice_no,
          nextCols.invoice_date,
          nextCols.supplier,
          nextCols.customer,
          nextCols.subtotal,
          nextCols.tax,
          nextCols.total,
          nextCols.currency,
          JSON.stringify(updatedRaw),
          JSON.stringify(updatedConf),
          JSON.stringify(updatedSrc),
          current.llm_provider ?? null,
          current.llm_model ?? null,
          userId,
        ],
      );
      const newId = inserted.rows[0].id;

      for (const ch of changedFields) {
        await client.query(
          `INSERT INTO corrections (extraction_id, field, old_value, new_value, reason, user_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [newId, ch.dtoKey, ch.oldVal, ch.newVal, dto.reason || 'Manual reviewer edit', userId],
        );
      }

      const itemsToInsert = dto.line_items
        ? dto.line_items.map((it) => ({
            description: it.description ?? null,
            quantity: it.quantity ?? null,
            unit_price: it.unit_price ?? null,
            amount: it.amount ?? null,
            confidence: 1.0,
          }))
        : prevItems;

      for (let i = 0; i < itemsToInsert.length; i++) {
        const it = itemsToInsert[i];
        await client.query(
          `INSERT INTO line_items (extraction_id, line_order, description, qty, unit_price, amount, confidence)
           VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6::numeric, $7)`,
          [newId, i, it.description, it.quantity, it.unit_price, it.amount, it.confidence ?? 1.0],
        );
      }

      return newId;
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

    const valResult = await this.validationService.validateAndPersist(documentId, newExtractionId, sha256, input);
    await this.db.query(
      `UPDATE documents SET status = $2, updated_at = NOW() WHERE id = $1`,
      [documentId, valResult.needsReview ? 'needs_review' : 'completed'],
    );

    return this.getByDocumentId(documentId, segmentIndex);
  }

  async approveDocument(documentId: string, userId: string, dto: ApproveDocumentDto = {}) {
    const docRes = await this.db.query<{ status: DocumentStatus }>(
      'SELECT status FROM documents WHERE id = $1',
      [documentId],
    );
    if (docRes.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    assertValidTransition(docRes.rows[0].status, 'approved');

    const ext = await this.db.query<{ id: string; version: number }>(
      'SELECT id, version FROM extractions WHERE document_id = $1 AND is_current = TRUE ORDER BY segment_index ASC LIMIT 1',
      [documentId],
    );
    if (ext.rowCount === 0) {
      throw new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'No extraction found to approve.' });
    }

    if (dto.expectedVersion !== undefined && dto.expectedVersion !== ext.rows[0].version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: `Document changed (expected v${dto.expectedVersion}, current v${ext.rows[0].version}).`,
      });
    }

    // LL-D04: Guard against silently approving unresolved error-severity validation issues
    const openErrors = await this.db.query<{ id: string; code: string }>(
      `SELECT vi.id, vi.code FROM validation_issues vi
       JOIN extractions e ON e.id = vi.extraction_id
       WHERE e.document_id = $1 AND e.is_current = TRUE AND vi.severity = 'error' AND vi.resolved = FALSE`,
      [documentId],
    );
    const ackSet = new Set(dto.acknowledgedIssueIds || []);
    const unacknowledged = openErrors.rows.filter((e) => !ackSet.has(e.id));
    if (unacknowledged.length > 0 || (openErrors.rows.length > 0 && !dto.reason?.trim())) {
      throw new ConflictException({
        code: 'UNRESOLVED_ERRORS',
        message: 'Document has unresolved error-severity validation issues. Fix them or acknowledge each issue with a reason.',
        details: { unacknowledgedIssues: unacknowledged },
      });
    }

    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE extractions SET needs_review = FALSE, approved_by = $2, approved_at = NOW(), updated_at = NOW()
         WHERE document_id = $1 AND is_current = TRUE`,
        [documentId, userId],
      );
      await client.query(
        `UPDATE validation_issues SET resolved = TRUE, resolved_by = $2, resolved_at = NOW()
         WHERE extraction_id IN (SELECT id FROM extractions WHERE document_id = $1 AND is_current = TRUE)`,
        [documentId, userId],
      );
      await client.query(`UPDATE documents SET status = 'approved', updated_at = NOW() WHERE id = $1`, [documentId]);
      await client.query(
        `INSERT INTO approvals (document_id, extraction_id, extraction_version, action, user_id, reason, acknowledged_issue_ids)
         VALUES ($1, $2, $3, 'approved', $4, $5, $6::jsonb)`,
        [
          documentId,
          ext.rows[0].id,
          ext.rows[0].version,
          userId,
          dto.reason || 'Approved',
          JSON.stringify(dto.acknowledgedIssueIds || []),
        ],
      );
    });

    const next = await this.db.query<{ id: string }>(
      `SELECT id FROM documents WHERE status = 'needs_review' AND id <> $1 ORDER BY uploaded_at ASC LIMIT 1`,
      [documentId],
    );

    return { documentId, status: 'approved', nextReviewId: next.rows[0]?.id ?? null };
  }

  async rejectDocument(documentId: string, userId: string, dto: RejectDocumentDto) {
    const docRes = await this.db.query<{ status: DocumentStatus }>(
      'SELECT status FROM documents WHERE id = $1',
      [documentId],
    );
    if (docRes.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    assertValidTransition(docRes.rows[0].status, 'rejected');

    const ext = await this.db.query<{ id: string; version: number }>(
      'SELECT id, version FROM extractions WHERE document_id = $1 AND is_current = TRUE LIMIT 1',
      [documentId],
    );

    await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE documents SET status = 'rejected', error_message = $2, updated_at = NOW() WHERE id = $1`,
        [documentId, dto.reason],
      );
      if (ext.rows[0]) {
        await client.query(
          `INSERT INTO approvals (document_id, extraction_id, extraction_version, action, user_id, reason)
           VALUES ($1, $2, $3, 'rejected', $4, $5)`,
          [documentId, ext.rows[0].id, ext.rows[0].version, userId, dto.reason],
        );
      }
      await client.query(
        `INSERT INTO processing_events (document_id, stage, status, error, metadata)
         VALUES ($1, 'review', 'completed', $2, $3::jsonb)`,
        [documentId, dto.reason, JSON.stringify({ rejected_by: userId })],
      );
    });
    return { documentId, status: 'rejected' };
  }
}
