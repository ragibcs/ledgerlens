-- =============================================================================
-- Ledgerlight — PostgreSQL Schema
-- Hard Rule: Money columns are strictly NUMERIC(18,4), never float.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- Users & RBAC
CREATE TABLE IF NOT EXISTS users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    full_name       VARCHAR(255) NOT NULL DEFAULT 'Reviewer',
    role            VARCHAR(32) NOT NULL DEFAULT 'reviewer'
                    CHECK (role IN ('admin', 'reviewer', 'viewer')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Uploaded documents
CREATE TABLE IF NOT EXISTS documents (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    filename        VARCHAR(512) NOT NULL,
    stored_path     TEXT NOT NULL,
    mime            VARCHAR(128) NOT NULL,
    sha256          CHAR(64) NOT NULL,
    size            BIGINT NOT NULL CHECK (size >= 0),
    page_count      INTEGER NOT NULL DEFAULT 0,
    status          VARCHAR(32) NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued', 'processing', 'completed', 'needs_review', 'approved', 'rejected', 'failed')),
    source_type     VARCHAR(32) NOT NULL DEFAULT 'unknown'
                    CHECK (source_type IN ('pdf_digital', 'pdf_scanned', 'pdf_mixed', 'image', 'tiff', 'xlsx', 'xls', 'csv', 'unknown')),
    document_class  VARCHAR(32) NOT NULL DEFAULT 'unknown'
                    CHECK (document_class IN ('invoice', 'receipt', 'spreadsheet', 'non_invoice', 'unknown')),
    ocr_used        BOOLEAN NOT NULL DEFAULT FALSE,
    processing_ms   INTEGER,
    error_message   TEXT,
    last_job_id     VARCHAR(128),
    uploaded_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents(sha256);
CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(status);
CREATE INDEX IF NOT EXISTS idx_documents_uploaded_at ON documents(uploaded_at DESC);

-- Page-level parsed / OCR text (supports streaming & 1000+ page fan-out/fan-in)
CREATE TABLE IF NOT EXISTS document_pages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_no         INTEGER NOT NULL CHECK (page_no >= 1),
    page_hash       CHAR(64),
    text            TEXT NOT NULL DEFAULT '',
    ocr_used        BOOLEAN NOT NULL DEFAULT FALSE,
    ocr_confidence  NUMERIC(5,4),
    sheet_name      VARCHAR(255),
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, page_no)
);

CREATE INDEX IF NOT EXISTS idx_document_pages_doc ON document_pages(document_id, page_no);
CREATE INDEX IF NOT EXISTS idx_document_pages_hash ON document_pages(page_hash);

-- Extracted invoice records (versioned, NUMERIC(18,4) money columns)
CREATE TABLE IF NOT EXISTS extractions (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id       UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    segment_index     INTEGER NOT NULL DEFAULT 0,
    invoice_no        VARCHAR(128),
    invoice_date      DATE,
    supplier          VARCHAR(512),
    customer          VARCHAR(512),
    subtotal          NUMERIC(18,4),
    tax               NUMERIC(18,4),
    total             NUMERIC(18,4),
    currency          CHAR(3),
    raw_json          JSONB NOT NULL DEFAULT '{}'::jsonb,
    field_confidence  JSONB NOT NULL DEFAULT '{}'::jsonb,
    source_snippets   JSONB NOT NULL DEFAULT '{}'::jsonb,
    overall_confidence NUMERIC(5,4) NOT NULL DEFAULT 0,
    llm_provider      VARCHAR(64),
    llm_model         VARCHAR(128),
    needs_review      BOOLEAN NOT NULL DEFAULT TRUE,
    approved_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at       TIMESTAMPTZ,
    version           INTEGER NOT NULL DEFAULT 1,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_extractions_doc ON extractions(document_id);
CREATE INDEX IF NOT EXISTS idx_extractions_invoice_no ON extractions(invoice_no);
CREATE INDEX IF NOT EXISTS idx_extractions_supplier ON extractions(supplier);
CREATE INDEX IF NOT EXISTS idx_extractions_invoice_date ON extractions(invoice_date);
CREATE INDEX IF NOT EXISTS idx_extractions_needs_review ON extractions(needs_review);
CREATE INDEX IF NOT EXISTS idx_extractions_dup_lookup ON extractions(LOWER(supplier), LOWER(invoice_no), total);

-- Line items (NUMERIC(18,4) money & quantity)
CREATE TABLE IF NOT EXISTS line_items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    extraction_id   UUID NOT NULL REFERENCES extractions(id) ON DELETE CASCADE,
    line_order      INTEGER NOT NULL DEFAULT 0,
    description     TEXT,
    qty             NUMERIC(18,4),
    unit_price      NUMERIC(18,4),
    amount          NUMERIC(18,4),
    confidence      NUMERIC(5,4) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_line_items_extraction ON line_items(extraction_id, line_order);

-- Validation issues
CREATE TABLE IF NOT EXISTS validation_issues (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    extraction_id   UUID NOT NULL REFERENCES extractions(id) ON DELETE CASCADE,
    code            VARCHAR(64) NOT NULL CHECK (code IN (
                        'MISSING_FIELD', 'INVALID_NUMBER', 'LINE_TOTAL_MISMATCH',
                        'SUBTOTAL_MISMATCH', 'TOTAL_MISMATCH', 'DUPLICATE_INVOICE',
                        'DUPLICATE_FILE', 'INVALID_DATE', 'INVALID_CURRENCY',
                        'CROSS_DOC_MISMATCH', 'LOW_CONFIDENCE'
                    )),
    severity        VARCHAR(16) NOT NULL CHECK (severity IN ('error', 'warning')),
    field           VARCHAR(128),
    message         TEXT NOT NULL,
    details         JSONB NOT NULL DEFAULT '{}'::jsonb,
    resolved        BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    resolved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_validation_issues_extraction ON validation_issues(extraction_id);
CREATE INDEX IF NOT EXISTS idx_validation_issues_code ON validation_issues(code);

-- Audited manual corrections
CREATE TABLE IF NOT EXISTS corrections (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    extraction_id   UUID NOT NULL REFERENCES extractions(id) ON DELETE CASCADE,
    field           VARCHAR(128) NOT NULL,
    old_value       TEXT,
    new_value       TEXT,
    reason          TEXT,
    user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corrections_extraction ON corrections(extraction_id, created_at DESC);

-- Processing events & job history (reprocess-safe)
CREATE TABLE IF NOT EXISTS processing_events (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    job_id          VARCHAR(128),
    stage           VARCHAR(64) NOT NULL,
    status          VARCHAR(32) NOT NULL CHECK (status IN ('started', 'completed', 'failed', 'skipped', 'retrying')),
    duration_ms     INTEGER,
    error           TEXT,
    metadata        JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_processing_events_doc ON processing_events(document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_processing_events_job ON processing_events(job_id);

-- Searchable text chunks (PostgreSQL full-text tsvector + Qdrant point ID)
CREATE TABLE IF NOT EXISTS chunks (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id     UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_no         INTEGER NOT NULL DEFAULT 1,
    chunk_index     INTEGER NOT NULL DEFAULT 0,
    text            TEXT NOT NULL,
    tsv             TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', coalesce(text, ''))) STORED,
    qdrant_point_id UUID,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(document_id, page_no);
CREATE INDEX IF NOT EXISTS idx_chunks_tsv ON chunks USING GIN(tsv);
CREATE INDEX IF NOT EXISTS idx_chunks_trgm ON chunks USING GIN(text gin_trgm_ops);
