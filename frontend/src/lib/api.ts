const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

export interface DocumentItem {
  id: string;
  filename: string;
  mime: string;
  size: number;
  page_count: number;
  status: 'queued' | 'processing' | 'completed' | 'needs_review' | 'approved' | 'rejected' | 'failed';
  source_type: string;
  document_class: string;
  ocr_used: boolean;
  processing_ms: number | null;
  error_message: string | null;
  uploaded_at: string;
  invoice_no: string | null;
  invoice_date: string | null;
  supplier: string | null;
  customer: string | null;
  total: string | null;
  currency: string | null;
  needs_review: boolean | null;
  confidence: number | null;
  open_issues: number | null;
}

export interface ExtractedField {
  value: string | null;
  confidence: number | null;
  source: string | null;
  editedBy?: string | null;
  editedAt?: string | null;
}

export interface ValidationIssue {
  id: string;
  code: string;
  severity: 'error' | 'warning';
  field: string;
  message: string;
  details: Record<string, unknown>;
  resolved: boolean;
}

export interface ExtractionDetail {
  id: string;
  documentId: string;
  version: number;
  needsReview: boolean;
  overallConfidence: number;
  llmProvider: string | null;
  llmModel: string | null;
  updatedAt: string;
  fields: {
    invoice_number: ExtractedField;
    invoice_date: ExtractedField;
    supplier_name: ExtractedField;
    customer_name: ExtractedField;
    subtotal: ExtractedField;
    tax: ExtractedField;
    total: ExtractedField;
    currency: ExtractedField;
  };
  lineItems: Array<{
    id: string;
    description: string | null;
    quantity: string | null;
    unit_price: string | null;
    amount: string | null;
    confidence: number;
  }>;
  validationIssues: ValidationIssue[];
  corrections: Array<{
    id: string;
    field: string;
    old_value: string | null;
    new_value: string | null;
    reason: string | null;
    created_at: string;
    user_email: string | null;
    user_name: string | null;
  }>;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      msg = body?.error?.message || body?.message || msg;
    } catch {
      // response had no JSON body
    }
    throw new ApiError(msg, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export function getFileUrl(documentId: string): string {
  return `${API_BASE}/documents/${documentId}/file`;
}

export function getEventsUrl(documentId: string): string {
  return `${API_BASE}/documents/${documentId}/events`;
}
