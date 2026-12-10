const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: string;
}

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
  confidence: number;
  source: string | null;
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

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('ll_token');
}

export function setAuth(token: string, user: UserProfile): void {
  localStorage.setItem('ll_token', token);
  localStorage.setItem('ll_user', JSON.stringify(user));
}

export function clearAuth(): void {
  localStorage.removeItem('ll_token');
  localStorage.removeItem('ll_user');
}

export function getStoredUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem('ll_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      msg = body?.error?.message || body?.message || msg;
    } catch {
      // ignore json parse error
    }
    if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      clearAuth();
      window.location.href = '/login';
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export function getFileUrl(documentId: string): string {
  const tok = getToken();
  return `${API_BASE}/documents/${documentId}/file${tok ? `?token=${encodeURIComponent(tok)}` : ''}`;
}

export function getEventsUrl(documentId: string): string {
  const tok = getToken();
  return `${API_BASE}/documents/${documentId}/events${tok ? `?token=${encodeURIComponent(tok)}` : ''}`;
}
