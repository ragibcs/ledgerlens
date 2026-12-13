import { Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FlowProducer, Job, Queue, UnrecoverableError, Worker } from 'bullmq';
import * as fs from 'fs';
import Redis from 'ioredis';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';
import { ParsedPagePayload, ProcessingClient, ProcessingClientError } from '../../common/clients/processing.client';
import { StructuredLogger } from '../../common/logger/structured-logger.service';
import { DatabaseService } from '../../database/database.service';
import { SearchService } from '../search/search.service';
import { SettingsService } from '../settings/settings.service';
import { isValidIsoDate } from '../validation/validation.engine';
import { ValidationService } from '../validation/validation.service';
import { ExtractionInput } from '../validation/validation.types';

export interface DocumentProgressEvent {
  documentId: string;
  jobId: string;
  stage: string;
  status: string;
  progress: number;
  message: string;
  timestamp: string;
}

export interface ProcessDocumentJobData {
  documentId: string;
  provider?: string;
  model?: string;
  forceExtract?: boolean;
  requestId?: string;
  fanOutDone?: boolean;
}

const QUEUE_NAME = 'ledgerlight-documents';
const PAGE_QUEUE_NAME = 'ledgerlight-page-batches';
const EVENTS_CHANNEL = 'ledgerlight:doc-events';

/** Strip NUL (0x00) and non-printable C0 control chars rejected by PostgreSQL UTF-8 TEXT/JSONB. */
export function sanitizePgText(value: string | null | undefined): string {
  if (!value) return '';
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (
      code === 0x09 || // \t
      code === 0x0a || // \n
      code === 0x0d || // \r
      (code >= 0x20 && code !== 0x7f)
    ) {
      out += value[i];
    }
  }
  return out;
}

/** Recursively sanitize all string values inside a JSON-serializable structure before PostgreSQL JSONB writes. */
export function sanitizePgJson<T>(value: T): T {
  if (typeof value === 'string') {
    return sanitizePgText(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePgJson(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[sanitizePgText(k)] = sanitizePgJson(v);
    }
    return out as T;
  }
  return value;
}

export interface ClassifiedJobError {
  code: string;
  permanent: boolean;
  retryAfterSeconds?: number;
}

export function classifyJobError(err: unknown): ClassifiedJobError {
  const msg = (err as Error)?.message || 'Processing failed';
  const pgCode = typeof (err as { code?: unknown })?.code === 'string' ? (err as { code: string }).code : '';
  if (/^2[23]/.test(pgCode)) {
    return { code: 'DB_DATA_ERROR', permanent: true };
  }
  if (err instanceof ProcessingClientError) {
    if (!err.isRetryable) {
      return { code: `PROCESSING_HTTP_${err.status}`, permanent: true };
    }
    return {
      code: err.status === 429 ? 'RATE_LIMITED' : err.status === 408 ? 'LLM_TIMEOUT' : 'PROCESSING_UPSTREAM_5XX',
      permanent: false,
      retryAfterSeconds: err.retryAfterSeconds,
    };
  }
  const errName = (err as Error)?.name || '';
  if (errName === 'TimeoutError' || errName === 'AbortError') {
    return { code: 'LLM_TIMEOUT', permanent: false };
  }
  const code = classifyErrorCode(msg);
  const permanent =
    code === 'PASSWORD_REQUIRED' ||
    code === 'PDF_TRUNCATED' ||
    code === 'UNSUPPORTED_FILE_TYPE';
  return { code, permanent };
}

function classifyErrorCode(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('password-protected') || lower.includes('encrypted')) return 'PASSWORD_REQUIRED';
  if (lower.includes('corrupted') || lower.includes('xref') || lower.includes('truncated')) return 'PDF_TRUNCATED';
  if (lower.includes('timeout') || lower.includes('timed out')) return 'LLM_TIMEOUT';
  if (lower.includes('unsupported')) return 'UNSUPPORTED_FILE_TYPE';
  return 'PROCESSING_ERROR';
}

function mapSpreadsheetRowToExtraction(row: Record<string, unknown>): ExtractionInput | null {
  const get = (...keys: string[]): string | null => {
    for (const [k, v] of Object.entries(row)) {
      const nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(nk) && v !== null && v !== undefined && String(v).trim() !== '') {
        return String(v).trim();
      }
    }
    return null;
  };

  const invoiceNo = get('invoiceno', 'invoicenumber', 'invoice', 'invno', 'inv');
  const supplier = get('supplier', 'suppliername', 'vendor', 'vendorname', 'seller');
  const total = get('total', 'amount', 'totaldue', 'grandtotal', 'amountdue');

  if (!invoiceNo && !total) return null;

  const mk = (val: string | null, conf = 0.95) => ({
    value: val,
    confidence: val ? conf : 0.0,
    source: val,
  });

  return {
    invoice_number: mk(invoiceNo),
    invoice_date: mk(get('invoicedate', 'date', 'issuedate')),
    supplier_name: mk(supplier),
    customer_name: mk(get('customer', 'customername', 'buyer', 'client')),
    subtotal: mk(get('subtotal', 'net', 'netamount')),
    tax: mk(get('tax', 'vat', 'gst')),
    total: mk(total),
    currency: mk(get('currency', 'curr', 'ccy')),
    line_items: [],
  };
}

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private queue: Queue | null = null;
  private pageQueue: Queue | null = null;
  private flowProducer: FlowProducer | null = null;
  private worker: Worker | null = null;
  private pageWorker: Worker | null = null;
  private pubRedis: Redis | null = null;
  private subRedis: Redis | null = null;
  private readonly events$ = new Subject<DocumentProgressEvent>();

  private readonly processing: ProcessingClient;

  constructor(
    private readonly config: ConfigService,
    private readonly db: DatabaseService,
    private readonly validationService: ValidationService,
    private readonly searchService: SearchService,
    private readonly logger: StructuredLogger,
    @Optional() processingClient?: ProcessingClient,
    @Optional() private readonly settingsService?: SettingsService,
  ) {
    this.processing = processingClient ?? new ProcessingClient(config);
  }

  private redisConnection() {
    return {
      host: this.config.get<string>('redisHost') || 'localhost',
      port: this.config.get<number>('redisPort') || 6379,
      password: this.config.get<string>('redisPassword') || undefined,
      maxRetriesPerRequest: null,
    };
  }

  onModuleInit(): void {
    if (process.env.DISABLE_WORKERS === 'true') {
      return;
    }
    const connection = this.redisConnection();
    this.queue = new Queue(QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: 500,
        removeOnFail: 500,
      },
    });
    this.pageQueue = new Queue(PAGE_QUEUE_NAME, { connection });
    this.flowProducer = new FlowProducer({ connection });

    // Multi-replica SSE via Redis Pub/Sub
    this.pubRedis = new Redis(connection);
    this.subRedis = new Redis(connection);
    this.subRedis.subscribe(EVENTS_CHANNEL).catch(() => {});
    this.subRedis.on('message', (_channel, msg) => {
      try {
        const parsed = JSON.parse(msg) as DocumentProgressEvent;
        this.events$.next(parsed);
      } catch {
        // ignore malformed event
      }
    });

    const concurrency = this.config.get<number>('queueConcurrency') || 4;
    const rateLimit = this.config.get<number>('llmRateLimitPerMin') || 30;

    this.worker = new Worker<ProcessDocumentJobData>(
      QUEUE_NAME,
      async (job) => this.processDocument(job),
      {
        connection,
        concurrency,
        lockDuration: 120_000,
        stalledInterval: 30_000,
        limiter: { max: rateLimit, duration: 60_000 },
      },
    );

    this.pageWorker = new Worker(
      PAGE_QUEUE_NAME,
      async (job) => this.processPageBatch(job),
      { connection, concurrency, lockDuration: 120_000, stalledInterval: 30_000 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error(`Job attempt ${job?.attemptsMade ?? 1} failed: ${err.message}`, err.stack, {
        document_id: job?.data?.documentId,
        job_id: job?.id,
      });
    });
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([
      this.worker?.close(),
      this.pageWorker?.close(),
      this.flowProducer?.close(),
      this.queue?.close(),
      this.pageQueue?.close(),
      this.pubRedis?.quit(),
      this.subRedis?.quit(),
    ]);
  }

  streamDocumentEvents(documentId: string): Observable<MessageEvent> {
    const docStream = this.events$.pipe(
      filter((ev) => ev.documentId === documentId),
      map((ev) => ({ data: ev }) as MessageEvent),
    );
    // LL-R09: 15-second heartbeat so idle reverse proxies never close the SSE stream
    const heartbeat = interval(15_000).pipe(
      map(() => ({ type: 'heartbeat', data: { timestamp: new Date().toISOString() } }) as MessageEvent),
    );
    return merge(docStream, heartbeat);
  }

  private emit(
    documentId: string,
    jobId: string,
    stage: string,
    status: string,
    progress: number,
    message: string,
  ) {
    const payload: DocumentProgressEvent = {
      documentId,
      jobId,
      stage,
      status,
      progress,
      message,
      timestamp: new Date().toISOString(),
    };
    if (this.pubRedis) {
      this.pubRedis.publish(EVENTS_CHANNEL, JSON.stringify(payload)).catch(() => {
        this.events$.next(payload);
      });
    } else {
      this.events$.next(payload);
    }
  }

  private async logStage(
    documentId: string,
    jobId: string,
    stage: string,
    status: 'started' | 'completed' | 'failed' | 'skipped' | 'retrying',
    durationMs?: number,
    error?: string,
    metadata: Record<string, unknown> = {},
  ) {
    await this.db.query(
      `INSERT INTO processing_events (document_id, job_id, stage, status, duration_ms, error, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [documentId, jobId, stage, status, durationMs ?? null, error ?? null, JSON.stringify(metadata)],
    );
  }

  async enqueueDocument(
    documentId: string,
    options: { provider?: string; model?: string; forceExtract?: boolean } = {},
  ): Promise<string> {
    if (!this.queue) {
      return `local-${documentId}`;
    }
    const jobId = `${documentId}-${Date.now()}`;
    // LL-D02: Write queued status BEFORE enqueueing so fast worker never races backward
    await this.db.query(
      `UPDATE documents
       SET status = 'queued', last_job_id = $2, error_message = NULL, updated_at = NOW()
       WHERE id = $1 AND status <> 'processing'`,
      [documentId, jobId],
    );
    await this.queue.add('process-document', { documentId, ...options }, { jobId });
    await this.logStage(documentId, jobId, 'enqueue', 'completed', 0, undefined, options);
    this.emit(documentId, jobId, 'enqueue', 'queued', 5, 'Document queued for processing');
    return jobId;
  }

  async reprocessDocument(
    documentId: string,
    options: { provider?: string; model?: string; forceExtract?: boolean } = {},
  ) {
    const doc = await this.db.query('SELECT id FROM documents WHERE id = $1', [documentId]);
    if (doc.rowCount === 0) {
      throw new NotFoundException({ code: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
    }
    const jobId = await this.enqueueDocument(documentId, options);
    return { documentId, jobId, status: 'queued' };
  }

  async reprocessAllFailed() {
    const failed = await this.db.query<{ id: string }>(
      `SELECT id FROM documents WHERE status = 'failed' ORDER BY uploaded_at DESC LIMIT 50`,
    );
    const queued: Array<{ documentId: string; jobId: string }> = [];
    for (const row of failed.rows) {
      const jobId = await this.enqueueDocument(row.id, { forceExtract: true });
      queued.push({ documentId: row.id, jobId });
    }
    return { reprocessed: queued.length, jobs: queued };
  }

  async listJobs(limit = 50) {
    const res = await this.db.query(
      `SELECT pe.id, pe.document_id, d.filename, d.status AS document_status,
              pe.job_id, pe.stage, pe.status, pe.duration_ms, pe.error, pe.metadata, pe.created_at
       FROM processing_events pe
       JOIN documents d ON d.id = pe.document_id
       ORDER BY pe.created_at DESC
       LIMIT $1`,
      [Math.min(Math.max(limit, 1), 200)],
    );
    return { jobs: res.rows };
  }

  async getQueueStats(): Promise<{
    healthy: boolean;
    status: 'healthy' | 'degraded' | 'unavailable';
    waiting: number;
    active: number;
    completed: number;
    failed: number;
    delayed: number;
    stalled: number;
    workers: number;
  }> {
    if (!this.queue) {
      return {
        healthy: false,
        status: 'unavailable',
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        stalled: 0,
        workers: 0,
      };
    }
    try {
      const client = (await this.queue.client) as unknown as { ping: () => Promise<string> };
      const pong = await client.ping();
      if (pong !== 'PONG') {
        return {
          healthy: false,
          status: 'unavailable',
          waiting: 0,
          active: 0,
          completed: 0,
          failed: 0,
          delayed: 0,
          stalled: 0,
          workers: 0,
        };
      }
      const [counts, workersList] = await Promise.all([
        this.queue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed'),
        this.queue.getWorkers(),
      ]);
      const workerCount = Array.isArray(workersList) ? workersList.length : 0;
      const healthy = workerCount > 0;
      return {
        healthy,
        status: healthy ? 'healthy' : 'degraded',
        waiting: counts.waiting ?? 0,
        active: counts.active ?? 0,
        completed: counts.completed ?? 0,
        failed: counts.failed ?? 0,
        delayed: counts.delayed ?? 0,
        stalled: 0,
        workers: workerCount,
      };
    } catch (err) {
      this.logger.warn(`Queue health check failed: ${(err as Error).message}`, 'JobsService');
      return {
        healthy: false,
        status: 'unavailable',
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        stalled: 0,
        workers: 0,
      };
    }
  }

  computeJobPriority(pageCount = 1): number {
    if (pageCount <= 5) return 1;
    if (pageCount <= 25) return 5;
    return 10;
  }

  planPageBatches(
    totalPages: number,
    batchSize = 10,
    completedPages: Set<number> = new Set(),
  ): Array<{ startPage: number; endPage: number }> {
    const batches: Array<{ startPage: number; endPage: number }> = [];
    for (let start = 1; start <= totalPages; start += batchSize) {
      const end = Math.min(totalPages, start + batchSize - 1);
      let allDone = true;
      for (let p = start; p <= end; p++) {
        if (!completedPages.has(p)) {
          allDone = false;
          break;
        }
      }
      if (!allDone) {
        batches.push({ startPage: start, endPage: end });
      }
    }
    return batches;
  }

  async listDeadLetterJobs(limit = 50) {
    if (!this.queue) return { deadLetter: [] };
    const failed = await this.queue.getFailed(0, Math.min(Math.max(limit, 1), 100) - 1);
    return {
      deadLetter: failed.map((j) => ({
        jobId: j.id,
        documentId: j.data?.documentId,
        attemptsMade: j.attemptsMade,
        failedReason: j.failedReason,
        timestamp: j.timestamp,
      })),
    };
  }

  private async parseBatchResilient(opts: {
    storedPath: string;
    filename: string;
    documentId: string;
    jobId: string;
    startPage?: number;
    endPage?: number;
    requestId?: string;
  }) {
    try {
      return await this.processing.parse({
        filePath: opts.storedPath,
        filename: opts.filename,
        documentId: opts.documentId,
        jobId: opts.jobId,
        startPage: opts.startPage,
        endPage: opts.endPage,
        requestId: opts.requestId,
      });
    } catch (err) {
      if (err instanceof ProcessingClientError && err.status === 400 && err.body.includes('INVALID_FILE_PATH')) {
        const fileBuf = fs.readFileSync(opts.storedPath);
        return this.processing.parse({
          fileBuf,
          filename: opts.filename,
          documentId: opts.documentId,
          jobId: opts.jobId,
          startPage: opts.startPage,
          endPage: opts.endPage,
          requestId: opts.requestId,
        });
      }
      throw err;
    }
  }

  private async processPageBatch(
    job: Job<{ documentId: string; storedPath: string; filename: string; startPage: number; endPage: number; requestId?: string }>,
  ) {
    const { documentId, storedPath, filename, startPage, endPage, requestId } = job.data;

    // Idempotent page-level resume: skip already-persisted page ranges
    const existingRes = await this.db.query<{ page_no: number }>(
      `SELECT page_no FROM document_pages WHERE document_id = $1 AND page_no BETWEEN $2 AND $3`,
      [documentId, startPage, endPage],
    );
    const existingSet = new Set(existingRes.rows.map((r) => r.page_no));
    const expectedCount = endPage - startPage + 1;
    if (existingSet.size >= expectedCount) {
      return { skipped: true, startPage, endPage };
    }

    const batchData = await this.parseBatchResilient({
      storedPath,
      filename,
      documentId,
      jobId: String(job.id),
      startPage,
      endPage,
      requestId,
    });

    for (const p of batchData.pages) {
      await this.db.query(
        `INSERT INTO document_pages (document_id, page_no, page_hash, text, ocr_used, ocr_confidence, sheet_name, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         ON CONFLICT (document_id, page_no) DO UPDATE
         SET page_hash = EXCLUDED.page_hash, text = EXCLUDED.text, ocr_used = EXCLUDED.ocr_used, ocr_confidence = EXCLUDED.ocr_confidence`,
        [
          documentId,
          p.page_no,
          p.page_hash,
          sanitizePgText(p.text),
          p.ocr_used,
          p.ocr_confidence,
          p.sheet_name ? sanitizePgText(p.sheet_name) : null,
          JSON.stringify(sanitizePgJson(p.metadata || {})),
        ],
      );
    }

    return { skipped: false, startPage, endPage, count: batchData.pages.length };
  }

  private async loadPersistedPagesResult(documentId: string, expectedPageCount?: number) {
    const existingRes = await this.db.query<ParsedPagePayload>(
      `SELECT page_no, page_hash, text, ocr_used, ocr_confidence::float, sheet_name, metadata
       FROM document_pages WHERE document_id = $1 ORDER BY page_no ASC`,
      [documentId],
    );
    const allPages = existingRes.rows;
    const anyOcr = allPages.some((p) => p.ocr_used);
    const anyDigital = allPages.some((p) => !p.ocr_used);
    const sourceType = anyOcr && anyDigital ? 'pdf_mixed' : anyOcr ? 'pdf_scanned' : 'pdf_digital';
    return {
      source_type: sourceType,
      page_count: expectedPageCount || allPages.length,
      ocr_used: anyOcr,
      pages: allPages,
      spreadsheet_rows: [] as Array<Record<string, unknown>>,
    };
  }

  private async parseWithLargePdfFanOut(
    documentId: string,
    jobId: string,
    storedPath: string,
    filename: string,
    mime: string,
    requestId?: string,
    jobData?: ProcessDocumentJobData,
  ): Promise<{
    deferredToFlow?: boolean;
    source_type: string;
    page_count: number;
    ocr_used: boolean;
    pages: ParsedPagePayload[];
    spreadsheet_rows: Array<Record<string, unknown>>;
  }> {
    if (jobData?.fanOutDone) {
      return this.loadPersistedPagesResult(documentId);
    }

    const threshold = this.config.get<number>('largePdfPageThreshold') || 20;
    const fileBuf = fs.readFileSync(storedPath);

    // Fast header inspection for PDFs to decide whether to fan out in bounded parallel 10-page batches (LL-N04)
    if (mime === 'application/pdf') {
      let info: { page_count: number } | null = null;
      try {
        info = await this.processing.inspect(fileBuf, filename, requestId);
      } catch (err) {
        if (err instanceof ProcessingClientError && !err.isRetryable) {
          throw err;
        }
      }
      if (info && info.page_count > threshold) {
        // Page-level resume: load already-persisted pages so crashes never re-OCR finished pages
        const existingRes = await this.db.query<ParsedPagePayload>(
          `SELECT page_no, page_hash, text, ocr_used, ocr_confidence::float, sheet_name, metadata
           FROM document_pages WHERE document_id = $1 ORDER BY page_no ASC`,
          [documentId],
        );
        const pageMap = new Map<number, ParsedPagePayload>();
        for (const row of existingRes.rows) pageMap.set(row.page_no, row);

        const remainingBatches = this.planPageBatches(info.page_count, 10, new Set(pageMap.keys()));

        // Real BullMQ FlowProducer parent/child fan-out when Redis flowProducer is active
        if (this.flowProducer && remainingBatches.length > 0 && jobData) {
          await this.flowProducer.add({
            name: 'process-document',
            queueName: QUEUE_NAME,
            data: { ...jobData, fanOutDone: true },
            children: remainingBatches.map(({ startPage, endPage }) => ({
              name: 'parse-page-batch',
              queueName: PAGE_QUEUE_NAME,
              data: {
                documentId,
                storedPath,
                filename,
                startPage,
                endPage,
                requestId,
              },
            })),
          });
          this.emit(
            documentId,
            jobId,
            'parse',
            'processing',
            20,
            `Enqueued ${remainingBatches.length} parallel page-batch child job(s) for ${info.page_count} pages`,
          );
          return {
            deferredToFlow: true,
            source_type: 'pdf_digital',
            page_count: info.page_count,
            ocr_used: false,
            pages: [],
            spreadsheet_rows: [],
          };
        }

        // Single-process fallback (when FlowProducer is unavailable) — still uses shared filePath
        const maxParallel = Math.max(1, Math.min(4, this.config.get<number>('queueConcurrency') || 4));
        for (let i = 0; i < remainingBatches.length; i += maxParallel) {
          const wave = remainingBatches.slice(i, i + maxParallel);
          const results = await Promise.all(
            wave.map(({ startPage, endPage }) =>
              this.parseBatchResilient({
                storedPath,
                filename,
                documentId,
                jobId,
                startPage,
                endPage,
                requestId,
              }),
            ),
          );

          for (const batchData of results) {
            for (const p of batchData.pages) {
              pageMap.set(p.page_no, p);
              await this.db.query(
                `INSERT INTO document_pages (document_id, page_no, page_hash, text, ocr_used, ocr_confidence, sheet_name, metadata)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
                 ON CONFLICT (document_id, page_no) DO UPDATE
                 SET page_hash = EXCLUDED.page_hash, text = EXCLUDED.text, ocr_used = EXCLUDED.ocr_used, ocr_confidence = EXCLUDED.ocr_confidence`,
                [documentId, p.page_no, p.page_hash, p.text, p.ocr_used, p.ocr_confidence, p.sheet_name, JSON.stringify(p.metadata || {})],
              );
            }
          }
          const pct = Math.min(44, 15 + Math.round((pageMap.size / info.page_count) * 29));
          this.emit(documentId, jobId, 'parse', 'processing', pct, `Parsed ${pageMap.size} / ${info.page_count} pages`);
        }

        const allPages = Array.from(pageMap.values()).sort((a, b) => a.page_no - b.page_no);
        const anyOcr = allPages.some((p) => p.ocr_used);
        const anyDigital = allPages.some((p) => !p.ocr_used);
        const sourceType = anyOcr && anyDigital ? 'pdf_mixed' : anyOcr ? 'pdf_scanned' : 'pdf_digital';
        return {
          source_type: sourceType,
          page_count: info.page_count,
          ocr_used: anyOcr,
          pages: allPages,
          spreadsheet_rows: [],
        };
      }
    }

    return this.processing.parse({
      fileBuf,
      filename,
      documentId,
      jobId,
      requestId,
    });
  }

  private async persistAndValidateExtraction(
    documentId: string,
    sha256: string,
    segmentIndex: number,
    ex: ExtractionInput,
    providerUsed: string,
    modelUsed: string,
  ) {
    const fieldConf = {
      invoice_number: ex.invoice_number.confidence,
      invoice_date: ex.invoice_date.confidence,
      supplier_name: ex.supplier_name.confidence,
      customer_name: ex.customer_name.confidence,
      subtotal: ex.subtotal.confidence,
      tax: ex.tax.confidence,
      total: ex.total.confidence,
      currency: ex.currency.confidence,
    };
    const sourceSnippets = {
      invoice_number: ex.invoice_number.source ?? null,
      invoice_date: ex.invoice_date.source ?? null,
      supplier_name: ex.supplier_name.source ?? null,
      customer_name: ex.customer_name.source ?? null,
      subtotal: ex.subtotal.source ?? null,
      tax: ex.tax.source ?? null,
      total: ex.total.source ?? null,
      currency: ex.currency.source ?? null,
    };

    const safeDate =
      ex.invoice_date.value && isValidIsoDate(ex.invoice_date.value)
        ? ex.invoice_date.value
        : null;
    const safeNum = (v: string | null) => (v && /^-?\d+(\.\d+)?$/.test(v) ? v : null);
    const safeCur = ex.currency.value && ex.currency.value.length === 3 ? ex.currency.value.toUpperCase() : null;

    // LL-D01 & LL-D02: Supersede previous current extraction & insert new extraction + line items atomically
    const extractionId = await this.db.withTransaction(async (client) => {
      await client.query(
        `UPDATE extractions SET is_current = FALSE, updated_at = NOW()
         WHERE document_id = $1 AND segment_index = $2 AND is_current = TRUE`,
        [documentId, segmentIndex],
      );
      const insertedExt = await client.query<{ id: string }>(
        `INSERT INTO extractions (
           document_id, segment_index, is_current, invoice_no, invoice_date, supplier, customer,
           subtotal, tax, total, currency, raw_json, field_confidence,
           source_snippets, llm_provider, llm_model
         ) VALUES (
           $1, $2, TRUE, $3, $4::date, $5, $6,
           $7::numeric, $8::numeric, $9::numeric, $10, $11::jsonb, $12::jsonb,
           $13::jsonb, $14, $15
         ) RETURNING id`,
        [
          documentId,
          segmentIndex,
          ex.invoice_number.value ? sanitizePgText(ex.invoice_number.value) : null,
          safeDate,
          ex.supplier_name.value ? sanitizePgText(ex.supplier_name.value) : null,
          ex.customer_name.value ? sanitizePgText(ex.customer_name.value) : null,
          safeNum(ex.subtotal.value),
          safeNum(ex.tax.value),
          safeNum(ex.total.value),
          safeCur,
          JSON.stringify(sanitizePgJson(ex)),
          JSON.stringify(fieldConf),
          JSON.stringify(sanitizePgJson(sourceSnippets)),
          providerUsed,
          modelUsed,
        ],
      );
      const newId = insertedExt.rows[0].id;
      for (let i = 0; i < (ex.line_items || []).length; i++) {
        const li = ex.line_items[i];
        await client.query(
          `INSERT INTO line_items (extraction_id, line_order, description, qty, unit_price, amount, confidence)
           VALUES ($1, $2, $3, $4::numeric, $5::numeric, $6::numeric, $7)`,
          [
            newId,
            i,
            sanitizePgText(li.description),
            safeNum(li.quantity),
            safeNum(li.unit_price),
            safeNum(li.amount),
            li.confidence ?? 0,
          ],
        );
      }
      return newId;
    });

    return this.validationService.validateAndPersist(documentId, extractionId, sha256, ex);
  }

  private async processDocument(job: Job<ProcessDocumentJobData>) {
    const { documentId, provider, model, forceExtract, requestId } = job.data;
    const jobId = String(job.id);
    const attempt = (job.attemptsMade || 0) + 1;
    const startTotal = Date.now();

    try {
      await this.db.query(`UPDATE documents SET status = 'processing', updated_at = NOW() WHERE id = $1`, [documentId]);
      const docRes = await this.db.query<{
        id: string;
        filename: string;
        stored_path: string;
        sha256: string;
        mime: string;
      }>('SELECT id, filename, stored_path, sha256, mime FROM documents WHERE id = $1', [documentId]);
      const doc = docRes.rows[0];
      if (!doc) throw new Error('Document row missing');

      // Stage 1: Parse + OCR (with page-batch fan-out for large PDFs)
      const tParse = Date.now();
      await this.logStage(documentId, jobId, 'parse', 'started', undefined, undefined, { attempt });
      this.emit(documentId, jobId, 'parse', 'started', 15, 'Parsing document and running OCR if needed');

      const parsed = await this.parseWithLargePdfFanOut(
        documentId,
        jobId,
        doc.stored_path,
        doc.filename,
        doc.mime,
        requestId,
        job.data,
      );
      if (parsed.deferredToFlow) {
        return;
      }

      await this.db.withTransaction(async (client) => {
        await client.query('DELETE FROM document_pages WHERE document_id = $1', [documentId]);
        for (const p of parsed.pages) {
          await client.query(
            `INSERT INTO document_pages (document_id, page_no, page_hash, text, ocr_used, ocr_confidence, sheet_name, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
            [
              documentId,
              p.page_no,
              p.page_hash,
              sanitizePgText(p.text),
              p.ocr_used,
              p.ocr_confidence,
              p.sheet_name ? sanitizePgText(p.sheet_name) : null,
              JSON.stringify(sanitizePgJson(p.metadata || {})),
            ],
          );
        }
        await client.query(
          `UPDATE documents SET source_type = $2, page_count = $3, ocr_used = $4, updated_at = NOW() WHERE id = $1`,
          [documentId, parsed.source_type, parsed.page_count, parsed.ocr_used],
        );
      });

      await this.logStage(documentId, jobId, 'parse', 'completed', Date.now() - tParse, undefined, {
        pages: parsed.page_count,
        ocr_used: parsed.ocr_used,
        source_type: parsed.source_type,
      });
      this.emit(documentId, jobId, 'parse', 'completed', 45, `Parsed ${parsed.page_count} page(s)`);

      // Stage 2: Segment & Extract (multi-invoice PDFs + multi-row spreadsheets)
      const tExt = Date.now();
      await this.logStage(documentId, jobId, 'extract', 'started');
      this.emit(documentId, jobId, 'extract', 'started', 55, 'Segmenting and extracting invoice fields');

      let anyNeedsReview = false;
      let totalIssues = 0;
      let docClass = 'invoice';

      const isSpreadsheet = ['xlsx', 'xls', 'csv'].includes(parsed.source_type);
      const mappedSheetExtractions = isSpreadsheet
        ? (parsed.spreadsheet_rows || [])
            .map((r) => mapSpreadsheetRowToExtraction(r))
            .filter((x): x is ExtractionInput => x !== null)
        : [];

      if (mappedSheetExtractions.length > 0) {
        docClass = 'spreadsheet';
        for (let idx = 0; idx < mappedSheetExtractions.length; idx++) {
          const valRes = await this.persistAndValidateExtraction(
            documentId,
            doc.sha256,
            idx,
            mappedSheetExtractions[idx],
            'spreadsheet_parser',
            'pandas-row-mapper',
          );
          if (valRes.needsReview) anyNeedsReview = true;
          totalIssues += valRes.issues.length;
        }
        await this.logStage(documentId, jobId, 'extract', 'completed', Date.now() - tExt, undefined, {
          provider: 'spreadsheet_parser',
          segments: mappedSheetExtractions.length,
        });
      } else {
        // Segment multi-page documents via Python /segment
        let segments: Array<{ segment_index: number; text: string }> = [
          { segment_index: 0, text: parsed.pages.map((p) => p.text).join('\n\n') },
        ];
        if (parsed.pages.length > 1) {
          const segList = await this.processing.segment(parsed.pages, isSpreadsheet, requestId);
          if (segList.length > 0) segments = segList;
        }

        const ocrConfs = parsed.pages
          .map((p) => p.ocr_confidence)
          .filter((c): c is number => typeof c === 'number' && !Number.isNaN(c));
        const meanOcrConf =
          ocrConfs.length > 0
            ? Number((ocrConfs.reduce((a, b) => a + b, 0) / ocrConfs.length).toFixed(4))
            : 1.0;

        const runtimeConfig = this.settingsService
          ? await this.settingsService.getRuntimeConfig().catch(() => undefined)
          : undefined;

        for (const seg of segments) {
          const extData = await this.processing.extract(
            {
              document_id: documentId,
              job_id: jobId,
              text: seg.text,
              provider: provider || undefined,
              model: model || undefined,
              force_extract: Boolean(forceExtract),
              ocr_confidence: meanOcrConf,
              ...(runtimeConfig ? { runtime_config: runtimeConfig } : {}),
            },
            requestId,
          );
          docClass = extData.document_class;
          // LL-D05: Short-circuit non-invoices so they don't flood review queue with 5x MISSING_FIELD
          if (extData.document_class === 'non_invoice' && !forceExtract) {
            continue;
          }
          const valRes = await this.persistAndValidateExtraction(
            documentId,
            doc.sha256,
            seg.segment_index,
            extData.extraction,
            extData.provider_used,
            extData.model_used,
          );
          if (valRes.needsReview) anyNeedsReview = true;
          totalIssues += valRes.issues.length;
        }

        await this.logStage(documentId, jobId, 'extract', 'completed', Date.now() - tExt, undefined, {
          segments: segments.length,
          issues: totalIssues,
        });
      }

      this.emit(documentId, jobId, 'validate', 'completed', 85, `Validation found ${totalIssues} issue(s)`);

      // Stage 3: Hybrid Index (LL-D02: isolated so Qdrant/embedding outage NEVER fails extraction)
      const tIdx = Date.now();
      let indexStatus: 'indexed' | 'failed' = 'indexed';
      try {
        await this.logStage(documentId, jobId, 'index', 'started');
        await this.searchService.indexDocumentChunks(documentId, parsed.pages);
        await this.logStage(documentId, jobId, 'index', 'completed', Date.now() - tIdx);
      } catch (idxErr) {
        indexStatus = 'failed';
        await this.logStage(documentId, jobId, 'index', 'failed', Date.now() - tIdx, (idxErr as Error).message);
      }

      const finalStatus = anyNeedsReview ? 'needs_review' : 'completed';
      const totalMs = Date.now() - startTotal;
      await this.db.query(
        `UPDATE documents
         SET status = $2, document_class = $3, index_status = $4, processing_ms = $5, error_message = NULL, updated_at = NOW()
         WHERE id = $1`,
        [documentId, finalStatus, docClass, indexStatus, totalMs],
      );
      this.emit(documentId, jobId, 'done', finalStatus, 100, `Completed in ${totalMs}ms`);
    } catch (err) {
      const msg = (err as Error).message || 'Processing failed';
      const classified = classifyJobError(err);
      const errorCode = classified.code;
      const isPermanent = classified.permanent;
      const isFinalAttempt = isPermanent || attempt >= (job.opts?.attempts || 3);

      await this.logStage(
        documentId,
        jobId,
        'pipeline',
        isFinalAttempt ? 'failed' : 'retrying',
        Date.now() - startTotal,
        msg,
        { attempt, error_code: errorCode, permanent: isPermanent },
      );

      if (isFinalAttempt) {
        await this.db.query(
          `UPDATE documents SET status = 'failed', error_message = $2, processing_ms = $3, updated_at = NOW() WHERE id = $1`,
          [documentId, `${errorCode}: ${msg}`, Date.now() - startTotal],
        );
        this.emit(documentId, jobId, 'pipeline', 'failed', 100, `${errorCode}: ${msg}`);
      }
      if (isPermanent) {
        throw new UnrecoverableError(`${errorCode}: ${msg}`);
      }
      throw err;
    }
  }
}
