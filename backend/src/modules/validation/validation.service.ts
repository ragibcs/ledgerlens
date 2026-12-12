import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../database/database.service';
import { runValidationEngine } from './validation.engine';
import { CrossDocReference, ExtractionInput, ValidationResult } from './validation.types';

@Injectable()
export class ValidationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
  ) {}

  async validateAndPersist(
    documentId: string,
    extractionId: string,
    sha256: string,
    extraction: ExtractionInput,
  ): Promise<ValidationResult> {
    // 1. Check duplicate file hash
    const dupFiles = await this.db.query<{ id: string }>(
      'SELECT id FROM documents WHERE sha256 = $1 AND id <> $2',
      [sha256, documentId],
    );

    // 2. Check duplicate invoice ONLY against OTHER non-rejected documents' current extractions (LL-D01)
    let duplicateInvoiceIds: string[] = [];
    if (extraction.supplier_name?.value && extraction.invoice_number?.value && extraction.total?.value) {
      const dupInv = await this.db.query<{ id: string }>(
        `SELECT e.id FROM extractions e
         JOIN documents d ON d.id = e.document_id
         WHERE e.document_id <> $1
           AND e.is_current = TRUE
           AND d.status <> 'rejected'
           AND LOWER(REGEXP_REPLACE(COALESCE(e.supplier, ''), '[^a-zA-Z0-9]', '', 'g')) =
               LOWER(REGEXP_REPLACE($2, '[^a-zA-Z0-9]', '', 'g'))
           AND LOWER(e.invoice_no) = LOWER($3)
           AND e.total = $4::numeric`,
        [
          documentId,
          extraction.supplier_name.value,
          extraction.invoice_number.value,
          extraction.total.value,
        ],
      );
      duplicateInvoiceIds = dupInv.rows.map((r) => r.id);
    }

    // 3. Cross-doc verification (compare across 7 dimensions against current extractions of non-rejected peer documents)
    const crossDocMatches: CrossDocReference[] = [];
    if (extraction.invoice_number?.value) {
      const peers = await this.db.query<{
        document_id: string;
        filename: string;
        invoice_no: string;
        supplier: string | null;
        invoice_date: string | null;
        currency: string | null;
        subtotal: string | null;
        tax: string | null;
        total: string | null;
        line_item_count: number;
        line_item_sum: string | null;
        source_type: string;
        review_status: string;
      }>(
        `SELECT e.document_id, d.filename, e.invoice_no, e.supplier,
                to_char(e.invoice_date, 'YYYY-MM-DD') AS invoice_date,
                e.currency, e.subtotal::text AS subtotal, e.tax::text AS tax, e.total::text AS total,
                (SELECT COUNT(*)::int FROM line_items li WHERE li.extraction_id = e.id) AS line_item_count,
                (SELECT SUM(li.amount)::text FROM line_items li WHERE li.extraction_id = e.id) AS line_item_sum,
                d.source_type, d.status AS review_status
         FROM extractions e
         JOIN documents d ON d.id = e.document_id
         WHERE e.document_id <> $1
           AND e.is_current = TRUE
           AND d.status <> 'rejected'
           AND LOWER(e.invoice_no) = LOWER($2)
         LIMIT 10`,
        [documentId, extraction.invoice_number.value],
      );
      for (const row of peers.rows) {
        crossDocMatches.push({
          documentId: row.document_id,
          filename: row.filename,
          invoiceNo: row.invoice_no,
          supplier: row.supplier,
          invoiceDate: row.invoice_date,
          currency: row.currency,
          subtotal: row.subtotal,
          tax: row.tax,
          total: row.total,
          lineItemCount: row.line_item_count,
          lineItemSum: row.line_item_sum,
          pageNo: 1,
          reviewStatus: row.review_status,
          sourceType: row.source_type,
        });
      }
    }

    const result = runValidationEngine(extraction, {
      tolerance: this.config.get<string>('validationTolerance') || '0.01',
      lowConfidenceThreshold: this.config.get<number>('lowConfidenceThreshold') || 0.75,
      duplicateFileIds: dupFiles.rows.map((r) => r.id),
      duplicateInvoiceIds,
      crossDocMatches,
    });

    await this.db.withTransaction(async (client) => {
      await client.query('DELETE FROM validation_issues WHERE extraction_id = $1', [extractionId]);
      for (const issue of result.issues) {
        await client.query(
          `INSERT INTO validation_issues (extraction_id, code, severity, field, message, details)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [
            extractionId,
            issue.code,
            issue.severity,
            issue.field,
            issue.message,
            JSON.stringify(issue.details),
          ],
        );
      }
      await client.query(
        `UPDATE extractions
         SET needs_review = $2, overall_confidence = $3, updated_at = NOW()
         WHERE id = $1`,
        [extractionId, result.needsReview, result.overallConfidence],
      );
    });

    return result;
  }

  async getDocumentValidation(documentId: string) {
    const ext = await this.db.query<{ id: string; needs_review: boolean; overall_confidence: string }>(
      `SELECT id, needs_review, overall_confidence::text
       FROM extractions WHERE document_id = $1 AND is_current = TRUE ORDER BY version DESC, created_at DESC LIMIT 1`,
      [documentId],
    );
    if (ext.rowCount === 0) {
      throw new NotFoundException({ code: 'EXTRACTION_NOT_FOUND', message: 'No extraction found for document.' });
    }
    const issues = await this.db.query(
      `SELECT id, code, severity, field, message, details, resolved, created_at
       FROM validation_issues
       WHERE extraction_id = $1
       ORDER BY CASE severity WHEN 'error' THEN 0 ELSE 1 END, created_at ASC`,
      [ext.rows[0].id],
    );
    return {
      documentId,
      extractionId: ext.rows[0].id,
      needsReview: ext.rows[0].needs_review,
      overallConfidence: Number(ext.rows[0].overall_confidence),
      issues: issues.rows,
    };
  }
}
