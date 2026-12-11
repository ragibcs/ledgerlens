const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: string;
  mustChangePassword?: boolean;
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

/**
 * LL-S01: Auth tokens live strictly in httpOnly cookies (ll_session), NEVER in localStorage or URLs.
 * Only non-sensitive user display metadata is cached in sessionStorage.
 */
export function setAuth(_token: string | undefined, user: UserProfile): void {
  if (typeof window !== 'undefined') {
    sessionStorage.setItem('ll_user', JSON.stringify(user));
  }
}

export function clearAuth(): void {
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem('ll_user');
  }
}

export function getStoredUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  const raw = sessionStorage.getItem('ll_user');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, _retried = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });
  if (!res.ok) {
    if (
      res.status === 401 &&
      !_retried &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/refresh') &&
      typeof window !== 'undefined'
    ) {
      const ref = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
      if (ref.ok) {
        return apiFetch<T>(path, init, true);
      }
    }
    let msg = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      msg = body?.error?.message || body?.message || msg;
    } catch {
      // ignore json parse error
    }
    if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      clearAuth();
      // Full browser navigation clears stale in-memory state after auth expiry outside React components
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/login?reason=expired');
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export function getFileUrl(documentId: string): string {
  return `${API_BASE}/documents/${documentId}/file`;
}

export function getEventsUrl(documentId: string): string {
  return `${API_BASE}/documents/${documentId}/events`;
}
