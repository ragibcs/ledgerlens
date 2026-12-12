import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExtractionInput } from '../../modules/validation/validation.types';

export interface ParsedPagePayload {
  page_no: number;
  page_hash: string;
  text: string;
  ocr_used: boolean;
  ocr_confidence: number | null;
  sheet_name: string | null;
  metadata: Record<string, unknown>;
}

export interface InspectResponse {
  page_count: number;
  mime?: string;
  encrypted?: boolean;
}

export interface ParseResponse {
  source_type: string;
  page_count: number;
  ocr_used: boolean;
  pages: ParsedPagePayload[];
  spreadsheet_rows: Array<Record<string, unknown>>;
}

export interface SegmentItem {
  segment_index: number;
  text: string;
}

export interface ExtractResponse {
  document_class: string;
  provider_used: string;
  model_used: string;
  extraction: ExtractionInput;
  unverified_fields: string[];
  harness_attempts?: number;
  harness_corrections?: string[];
  math_consistent?: boolean;
}

export interface EmbedResponse {
  dimension: number;
  vectors: number[][];
}

export interface RuntimeLlmConfig {
  llm_provider?: string;
  llm_fallback_order?: string;
  embedding_provider?: string;
  anthropic_api_key?: string;
  anthropic_model?: string;
  openai_api_key?: string;
  openai_model?: string;
  gemini_api_key?: string;
  gemini_model?: string;
  groq_api_key?: string;
  groq_model?: string;
  openai_compatible_base_url?: string;
  openai_compatible_api_key?: string;
  openai_compatible_model?: string;
}

export interface ProvidersInfoResponse {
  active_provider: string;
  fallback_order: string[];
  providers: Array<{
    provider: string;
    configured: boolean;
    default_model: string;
  }>;
}

export interface TestProviderResponse {
  ok: boolean;
  provider: string;
  model: string;
  latency_ms: number;
  message: string;
}

export class ProcessingClientError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly body: string;
  readonly retryAfterSeconds?: number;

  constructor(
    endpoint: string,
    status: number,
    body: string,
    retryAfterSeconds?: number,
  ) {
    super(`Processing ${endpoint} failed (${status}): ${body}`);
    this.name = 'ProcessingClientError';
    this.endpoint = endpoint;
    this.status = status;
    this.body = body;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  get isRetryable(): boolean {
    if (this.status === 408 || this.status === 429 || this.status >= 500 || this.status === 0) {
      return true;
    }
    return false;
  }
}

@Injectable()
export class ProcessingClient {
  constructor(private readonly config: ConfigService) {}

  private get baseUrl(): string {
    return (this.config.get<string>('processingServiceUrl') || 'http://localhost:8000').replace(/\/+$/, '');
  }

  private get internalToken(): string | undefined {
    return this.config.get<string>('internalApiToken') || process.env.INTERNAL_API_TOKEN || undefined;
  }

  private buildHeaders(
    extra: Record<string, string> = {},
    requestId?: string,
  ): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    const token = this.internalToken;
    if (token) {
      headers['X-Internal-Token'] = token;
    }
    if (requestId) {
      headers['X-Request-Id'] = requestId;
    }
    return headers;
  }

  private parseRetryAfter(resp: Response): number | undefined {
    const raw = resp.headers.get('retry-after');
    if (!raw) return undefined;
    const secs = Number(raw);
    if (!Number.isNaN(secs) && secs >= 0) return secs;
    const dt = Date.parse(raw);
    if (!Number.isNaN(dt)) return Math.max(0, Math.ceil((dt - Date.now()) / 1000));
    return undefined;
  }

  private async handleResponse<T>(endpoint: string, resp: Response): Promise<T> {
    if (!resp.ok) {
      const body = await resp.text();
      throw new ProcessingClientError(endpoint, resp.status, body, this.parseRetryAfter(resp));
    }
    return resp.json() as Promise<T>;
  }

  async health(requestId?: string): Promise<boolean> {
    try {
      const resp = await fetch(`${this.baseUrl}/health`, {
        headers: this.buildHeaders({}, requestId),
        signal: AbortSignal.timeout(3_000),
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  async inspect(fileBuf: Buffer, filename: string, requestId?: string): Promise<InspectResponse> {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(fileBuf)]), filename);
    const resp = await fetch(`${this.baseUrl}/inspect`, {
      method: 'POST',
      headers: this.buildHeaders({}, requestId),
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    return this.handleResponse<InspectResponse>('/inspect', resp);
  }

  async parse(opts: {
    fileBuf?: Buffer;
    filePath?: string;
    filename: string;
    documentId: string;
    jobId: string;
    startPage?: number;
    endPage?: number;
    requestId?: string;
  }): Promise<ParseResponse> {
    const form = new FormData();
    if (opts.filePath) {
      form.append('file_path', opts.filePath);
    } else if (opts.fileBuf) {
      form.append('file', new Blob([new Uint8Array(opts.fileBuf)]), opts.filename);
    } else {
      throw new Error('ProcessingClient.parse requires either fileBuf or filePath');
    }
    form.append('filename', opts.filename);
    form.append('document_id', opts.documentId);
    form.append('job_id', opts.jobId);
    if (opts.startPage !== undefined) form.append('start_page', String(opts.startPage));
    if (opts.endPage !== undefined) form.append('end_page', String(opts.endPage));

    const resp = await fetch(`${this.baseUrl}/parse`, {
      method: 'POST',
      headers: this.buildHeaders({}, opts.requestId),
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
    return this.handleResponse<ParseResponse>('/parse', resp);
  }

  async segment(
    pages: ParsedPagePayload[],
    isSpreadsheet: boolean,
    requestId?: string,
  ): Promise<SegmentItem[]> {
    const resp = await fetch(`${this.baseUrl}/segment?is_spreadsheet=${isSpreadsheet}`, {
      method: 'POST',
      headers: this.buildHeaders({ 'content-type': 'application/json' }, requestId),
      body: JSON.stringify(pages),
      signal: AbortSignal.timeout(30_000),
    });
    return this.handleResponse<SegmentItem[]>('/segment', resp);
  }

  async extract(
    payload: {
      document_id: string;
      job_id: string;
      text: string;
      provider?: string;
      model?: string;
      force_extract?: boolean;
      ocr_confidence?: number;
      runtime_config?: RuntimeLlmConfig;
    },
    requestId?: string,
  ): Promise<ExtractResponse> {
    const resp = await fetch(`${this.baseUrl}/extract`, {
      method: 'POST',
      headers: this.buildHeaders({ 'content-type': 'application/json' }, requestId),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120_000),
    });
    return this.handleResponse<ExtractResponse>('/extract', resp);
  }

  async embed(
    payload: {
      document_id?: string;
      texts: string[];
      input_type?: 'passage' | 'query';
      runtime_config?: RuntimeLlmConfig;
    },
    requestId?: string,
  ): Promise<EmbedResponse> {
    const resp = await fetch(`${this.baseUrl}/embed`, {
      method: 'POST',
      headers: this.buildHeaders({ 'content-type': 'application/json' }, requestId),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    return this.handleResponse<EmbedResponse>('/embed', resp);
  }

  async providers(requestId?: string): Promise<ProvidersInfoResponse> {
    const resp = await fetch(`${this.baseUrl}/providers`, {
      headers: this.buildHeaders({}, requestId),
      signal: AbortSignal.timeout(5_000),
    });
    return this.handleResponse<ProvidersInfoResponse>('/providers', resp);
  }

  async testProvider(
    payload: {
      provider: string;
      model?: string;
      runtime_config?: RuntimeLlmConfig;
    },
    requestId?: string,
  ): Promise<TestProviderResponse> {
    const resp = await fetch(`${this.baseUrl}/test-provider`, {
      method: 'POST',
      headers: this.buildHeaders({ 'content-type': 'application/json' }, requestId),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
    return this.handleResponse<TestProviderResponse>('/test-provider', resp);
  }
}
