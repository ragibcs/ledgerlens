import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProcessingClient } from '../../common/clients/processing.client';
import { DatabaseService } from '../../database/database.service';
import { StructuredLogger } from '../../common/logger/structured-logger.service';
import { SettingsService } from '../settings/settings.service';

export interface SearchQuery {
  q?: string;
  mode?: 'keyword' | 'semantic' | 'hybrid';
  supplier?: string;
  date_from?: string;
  date_to?: string;
  currency?: string;
  amount_min?: string;
  amount_max?: string;
  validation_status?: 'clean' | 'needs_review' | 'has_errors' | 'approved';
  needs_review?: string;
  limit?: number;
}

@Injectable()
export class SearchService {
  private readonly processing: ProcessingClient;

  constructor(
    private readonly db: DatabaseService,
    private readonly config: ConfigService,
    private readonly logger: StructuredLogger,
    @Optional() processingClient?: ProcessingClient,
    @Optional() private readonly settingsService?: SettingsService,
  ) {
    this.processing = processingClient ?? new ProcessingClient(config);
  }

  private qdrantHeaders(): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json' };
    const apiKey = process.env.QDRANT_API_KEY;
    if (apiKey) h['api-key'] = apiKey;
    return h;
  }

  async ensureQdrantCollection(dimension = 384): Promise<void> {
    const base = this.config.get<string>('qdrantUrl') || 'http://localhost:6333';
    const col = this.config.get<string>('qdrantCollection') || 'ledgerlight_chunks';
    const check = await fetch(`${base}/collections/${col}`, {
      headers: this.qdrantHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (check.ok) return;
    const createResp = await fetch(`${base}/collections/${col}`, {
      method: 'PUT',
      headers: this.qdrantHeaders(),
      body: JSON.stringify({
        vectors: { size: dimension, distance: 'Cosine' },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!createResp.ok) {
      throw new Error(`Qdrant collection create failed (${createResp.status}): ${await createResp.text()}`);
    }
  }

  async indexDocumentChunks(
    documentId: string,
    pages: Array<{ page_no: number; text: string }>,
  ): Promise<void> {
    const chunks: Array<{ page_no: number; chunk_index: number; text: string }> = [];
    for (const page of pages) {
      const clean = (page.text || '').replace(/\u0000/g, '').trim();
      if (!clean) continue;
      // Split into ~1000 char chunks with 150 char overlap
      const size = 1000;
      const step = 850;
      let idx = 0;
      for (let start = 0; start < clean.length; start += step) {
        const piece = clean.slice(start, start + size).trim();
        if (piece) {
          chunks.push({ page_no: page.page_no, chunk_index: idx++, text: piece });
        }
        if (start + size >= clean.length) break;
      }
    }

    await this.db.query('DELETE FROM chunks WHERE document_id = $1', [documentId]);
    if (chunks.length === 0) return;

    // Generate embeddings via Python processing service
    let vectors: number[][] = [];
    let dimension = 384;
    try {
      const runtimeConfig = this.settingsService
        ? await this.settingsService.getRuntimeConfig().catch(() => undefined)
        : undefined;
      const data = await this.processing.embed({
        document_id: documentId,
        texts: chunks.map((c) => c.text),
        input_type: 'passage',
        ...(runtimeConfig ? { runtime_config: runtimeConfig } : {}),
      });
      dimension = data.dimension;
      vectors = data.vectors;
    } catch (err) {
      this.logger.warn(`Embedding service unavailable: ${(err as Error).message}`, { document_id: documentId });
    }

    const qdrantPoints: Array<{ id: string; vector: number[]; payload: Record<string, unknown> }> = [];
    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const inserted = await this.db.query<{ id: string }>(
        `INSERT INTO chunks (document_id, page_no, chunk_index, text, qdrant_point_id)
         VALUES ($1, $2, $3, $4, gen_random_uuid())
         RETURNING qdrant_point_id::text AS id`,
        [documentId, ch.page_no, ch.chunk_index, ch.text],
      );
      if (vectors[i] && inserted.rows[0]?.id) {
        qdrantPoints.push({
          id: inserted.rows[0].id,
          vector: vectors[i],
          payload: {
            document_id: documentId,
            page_no: ch.page_no,
            text: ch.text.slice(0, 500),
          },
        });
      }
    }

    if (qdrantPoints.length > 0) {
      await this.ensureQdrantCollection(dimension);
      const base = this.config.get<string>('qdrantUrl') || 'http://localhost:6333';
      const col = this.config.get<string>('qdrantCollection') || 'ledgerlight_chunks';
      // LL-R07: Delete stale Qdrant points for this document_id before upsert
      await fetch(`${base}/collections/${col}/points/delete?wait=true`, {
        method: 'POST',
        headers: this.qdrantHeaders(),
        body: JSON.stringify({
          filter: { must: [{ key: 'document_id', match: { value: documentId } }] },
        }),
        signal: AbortSignal.timeout(10000),
      });
      const upsertResp = await fetch(`${base}/collections/${col}/points?wait=true`, {
        method: 'PUT',
        headers: this.qdrantHeaders(),
        body: JSON.stringify({ points: qdrantPoints }),
        signal: AbortSignal.timeout(15000),
      });
      if (!upsertResp.ok) {
        throw new Error(`Qdrant upsert failed (${upsertResp.status}): ${await upsertResp.text()}`);
      }
    }
  }

  async search(query: SearchQuery) {
    const t0 = Date.now();
    const mode = query.mode || 'hybrid';
    const q = (query.q || '').trim();
    const limit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);

    const degraded: string[] = [];
    const keywordHits =
      mode === 'keyword' || mode === 'hybrid' || !q ? await this.keywordSearch(query, limit) : [];
    const semanticRes =
      q && (mode === 'semantic' || mode === 'hybrid')
        ? await this.semanticSearch(q, query, limit)
        : { hits: [], degraded: false };
    if (semanticRes.degraded) degraded.push('semantic');
    const semanticHits = semanticRes.hits;

    if (mode === 'keyword' || !q) {
      return { mode: 'keyword', query: q, total: keywordHits.length, durationMs: Date.now() - t0, degraded, results: keywordHits };
    }
    if (mode === 'semantic') {
      return { mode: 'semantic', query: q, total: semanticHits.length, durationMs: Date.now() - t0, degraded, results: semanticHits };
    }

    // Reciprocal Rank Fusion (RRF) for hybrid mode
    const scores = new Map<string, { score: number; item: Record<string, unknown> }>();
    const k = 60;
    keywordHits.forEach((item, idx) => {
      const id = String(item.document_id);
      const prev = scores.get(id);
      const rrf = 1 / (k + idx + 1);
      scores.set(id, { score: (prev?.score || 0) + rrf, item: { ...item, match_mode: prev ? 'hybrid' : 'keyword' } });
    });
    semanticHits.forEach((item, idx) => {
      const id = String(item.document_id);
      const prev = scores.get(id);
      const rrf = 1 / (k + idx + 1);
      scores.set(id, {
        score: (prev?.score || 0) + rrf,
        item: prev ? { ...prev.item, match_mode: 'hybrid' } : { ...item, match_mode: 'semantic' },
      });
    });

    const merged = Array.from(scores.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => ({ ...entry.item, score: Number(entry.score.toFixed(4)) }));

    return { mode: 'hybrid', query: q, total: merged.length, durationMs: Date.now() - t0, degraded, results: merged };
  }

  private escapeLike(val: string): string {
    return val.replace(/[\\%_]/g, (m) => `\\${m}`);
  }

  private async keywordSearch(query: SearchQuery, limit: number): Promise<Array<Record<string, unknown>>> {
    const q = (query.q || '').trim();
    const where: string[] = [];
    const params: unknown[] = [];
    let p = 1;

    if (q) {
      where.push(
        `(c.tsv @@ plainto_tsquery('english', $${p}) OR d.filename ILIKE $${p + 1} ESCAPE '\\' OR e.supplier ILIKE $${p + 1} ESCAPE '\\' OR e.invoice_no ILIKE $${p + 1} ESCAPE '\\')`,
      );
      params.push(q, `%${this.escapeLike(q)}%`);
      p += 2;
    }
    if (query.supplier) {
      where.push(`e.supplier ILIKE $${p++} ESCAPE '\\'`);
      params.push(`%${this.escapeLike(query.supplier)}%`);
    }
    if (query.date_from) {
      where.push(`e.invoice_date >= $${p++}::date`);
      params.push(query.date_from);
    }
    if (query.date_to) {
      where.push(`e.invoice_date <= $${p++}::date`);
      params.push(query.date_to);
    }
    if (query.currency) {
      where.push(`UPPER(e.currency) = UPPER($${p++})`);
      params.push(query.currency.trim());
    }
    if (query.amount_min) {
      where.push(`e.total >= $${p++}::numeric`);
      params.push(query.amount_min.trim());
    }
    if (query.amount_max) {
      where.push(`e.total <= $${p++}::numeric`);
      params.push(query.amount_max.trim());
    }
    if (query.validation_status === 'approved') {
      where.push(`d.status = 'approved'`);
    } else if (query.validation_status === 'needs_review') {
      where.push(`(e.needs_review = TRUE OR d.status = 'needs_review')`);
    } else if (query.validation_status === 'clean') {
      where.push(`COALESCE(e.needs_review, FALSE) = FALSE AND d.status IN ('completed', 'approved')`);
    } else if (query.validation_status === 'has_errors') {
      where.push(
        `EXISTS (SELECT 1 FROM validation_issues vi WHERE vi.extraction_id = e.id AND vi.severity = 'error' AND vi.resolved = FALSE)`,
      );
    }
    if (query.needs_review === 'true' || query.needs_review === 'false') {
      where.push(`e.needs_review = $${p++}`);
      params.push(query.needs_review === 'true');
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rankExpr = q ? `COALESCE(ts_rank(c.tsv, plainto_tsquery('english', $1)), 0.5)` : '1.0';
    params.push(limit);

    // LL-Q01: Deduplicate best chunk per document in CTE, then outer ORDER BY score DESC LIMIT n
    const res = await this.db.query(
      `WITH ranked AS (
         SELECT DISTINCT ON (d.id)
           d.id AS document_id, d.filename, d.status, d.source_type, d.uploaded_at,
           e.invoice_no, to_char(e.invoice_date, 'YYYY-MM-DD') AS invoice_date,
           e.supplier, e.customer, e.total::text AS total, e.currency,
           e.needs_review, e.overall_confidence::float AS confidence,
           c.page_no, LEFT(COALESCE(c.text, ''), 240) AS snippet,
           ${rankExpr} AS score
         FROM documents d
         LEFT JOIN LATERAL (
           SELECT * FROM extractions WHERE document_id = d.id AND is_current = TRUE ORDER BY segment_index ASC LIMIT 1
         ) e ON TRUE
         LEFT JOIN chunks c ON c.document_id = d.id
         ${whereSql}
         ORDER BY d.id, score DESC
       )
       SELECT * FROM ranked
       ORDER BY score DESC, uploaded_at DESC
       LIMIT $${p}`,
      params,
    );
    return res.rows;
  }

  private async semanticSearch(
    q: string,
    filters: SearchQuery,
    limit: number,
  ): Promise<{ hits: Array<Record<string, unknown>>; degraded: boolean }> {
    const qdrantUrl = this.config.get<string>('qdrantUrl') || 'http://localhost:6333';
    const col = this.config.get<string>('qdrantCollection') || 'ledgerlight_chunks';

    try {
      const runtimeConfig = this.settingsService
        ? await this.settingsService.getRuntimeConfig().catch(() => undefined)
        : undefined;
      const embData = await this.processing.embed({
        texts: [q],
        input_type: 'query',
        ...(runtimeConfig ? { runtime_config: runtimeConfig } : {}),
      });
      const vector = embData.vectors[0];
      if (!vector) return { hits: [], degraded: false };

      const qResp = await fetch(`${qdrantUrl}/collections/${col}/points/search`, {
        method: 'POST',
        headers: this.qdrantHeaders(),
        body: JSON.stringify({ vector, limit: limit * 2, with_payload: true }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!qResp.ok) return { hits: [], degraded: true };
      const qData = (await qResp.json()) as {
        result: Array<{ score: number; payload?: { document_id?: string; page_no?: number; text?: string } }>;
      };

      const docScores = new Map<string, { score: number; page_no: number; snippet: string }>();
      for (const hit of qData.result || []) {
        const docId = hit.payload?.document_id;
        if (!docId) continue;
        if (!docScores.has(docId)) {
          docScores.set(docId, {
            score: hit.score,
            page_no: hit.payload?.page_no || 1,
            snippet: (hit.payload?.text || '').slice(0, 240),
          });
        }
      }
      const docIds = Array.from(docScores.keys());
      if (docIds.length === 0) return { hits: [], degraded: false };

      const where: string[] = ['d.id = ANY($1::uuid[])'];
      const params: unknown[] = [docIds];
      let p = 2;
      if (filters.supplier) {
        where.push(`e.supplier ILIKE $${p++}`);
        params.push(`%${filters.supplier}%`);
      }
      if (filters.date_from) {
        where.push(`e.invoice_date >= $${p++}::date`);
        params.push(filters.date_from);
      }
      if (filters.date_to) {
        where.push(`e.invoice_date <= $${p++}::date`);
        params.push(filters.date_to);
      }
      if (filters.currency) {
        where.push(`UPPER(e.currency) = UPPER($${p++})`);
        params.push(filters.currency.trim());
      }
      if (filters.amount_min) {
        where.push(`e.total >= $${p++}::numeric`);
        params.push(filters.amount_min.trim());
      }
      if (filters.amount_max) {
        where.push(`e.total <= $${p++}::numeric`);
        params.push(filters.amount_max.trim());
      }
      if (filters.validation_status === 'approved') {
        where.push(`d.status = 'approved'`);
      } else if (filters.validation_status === 'needs_review') {
        where.push(`(e.needs_review = TRUE OR d.status = 'needs_review')`);
      } else if (filters.validation_status === 'clean') {
        where.push(`COALESCE(e.needs_review, FALSE) = FALSE AND d.status IN ('completed', 'approved')`);
      } else if (filters.validation_status === 'has_errors') {
        where.push(
          `EXISTS (SELECT 1 FROM validation_issues vi WHERE vi.extraction_id = e.id AND vi.severity = 'error' AND vi.resolved = FALSE)`,
        );
      }
      if (filters.needs_review === 'true' || filters.needs_review === 'false') {
        where.push(`e.needs_review = $${p++}`);
        params.push(filters.needs_review === 'true');
      }

      const rows = await this.db.query(
        `SELECT d.id AS document_id, d.filename, d.status, d.source_type, d.uploaded_at,
                e.invoice_no, to_char(e.invoice_date, 'YYYY-MM-DD') AS invoice_date,
                e.supplier, e.customer, e.total::text AS total, e.currency,
                e.needs_review, e.overall_confidence::float AS confidence
         FROM documents d
         LEFT JOIN LATERAL (
           SELECT * FROM extractions WHERE document_id = d.id ORDER BY version DESC LIMIT 1
         ) e ON TRUE
         WHERE ${where.join(' AND ')}`,
        params,
      );

      const hits = rows.rows
        .map((row) => {
          const hit = docScores.get(String(row.document_id));
          return {
            ...row,
            page_no: hit?.page_no ?? 1,
            snippet: hit?.snippet ?? '',
            score: Number((hit?.score ?? 0).toFixed(4)),
          };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
      return { hits, degraded: false };
    } catch (err) {
      this.logger.warn(`Semantic search degraded: ${(err as Error).message}`, 'SearchService');
      return { hits: [], degraded: true };
    }
  }
}
