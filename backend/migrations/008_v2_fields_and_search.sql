-- Ledgerlens V2.0 Migration: Extended Extraction Fields, Performance Indexes, and RBAC Hardening
-- Backward-compatible: all new columns are nullable or have safe defaults.

ALTER TABLE extractions
  ADD COLUMN IF NOT EXISTS due_date DATE,
  ADD COLUMN IF NOT EXISTS discount NUMERIC(18,4),
  ADD COLUMN IF NOT EXISTS supplier_address TEXT,
  ADD COLUMN IF NOT EXISTS customer_address TEXT,
  ADD COLUMN IF NOT EXISTS payment_info TEXT,
  ADD COLUMN IF NOT EXISTS ocr_confidence NUMERIC(5,4),
  ADD COLUMN IF NOT EXISTS document_class TEXT DEFAULT 'invoice';

-- Ensure users table supports account lockout and role metadata for AUTH_MODE=optional|required
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS failed_login_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

-- High-value search, filtering, analytics, and cross-document verification indexes
CREATE INDEX IF NOT EXISTS idx_extractions_currency
  ON extractions (currency) WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_extractions_total
  ON extractions (total) WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_extractions_invoice_date
  ON extractions (invoice_date) WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_extractions_needs_review
  ON extractions (needs_review) WHERE is_current = TRUE;

CREATE INDEX IF NOT EXISTS idx_extractions_invoice_no_lower
  ON extractions (LOWER(invoice_no)) WHERE is_current = TRUE AND invoice_no IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_status_uploaded
  ON documents (status, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_uploaded_by
  ON documents (uploaded_by);

CREATE INDEX IF NOT EXISTS idx_validation_issues_code_sev
  ON validation_issues (code, severity);
