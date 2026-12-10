-- Migration 003: Phase 1 Data Integrity (LL-D01, LL-D02, LL-D04)

-- LL-D01: Track single current extraction per (document_id, segment_index)
ALTER TABLE extractions
  ADD COLUMN IF NOT EXISTS is_current BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS document_subtype VARCHAR(32) NOT NULL DEFAULT 'invoice'
    CHECK (document_subtype IN ('invoice', 'credit_note')),
  ADD COLUMN IF NOT EXISTS edited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_extractions_one_current
  ON extractions(document_id, segment_index)
  WHERE is_current = TRUE;

-- LL-D02: Separate indexing status so Qdrant outage never fails extraction
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS index_status VARCHAR(32) NOT NULL DEFAULT 'pending'
    CHECK (index_status IN ('pending', 'indexed', 'failed', 'skipped'));

-- LL-D04: Immutable approval audit trail
CREATE TABLE IF NOT EXISTS approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  extraction_id UUID NOT NULL REFERENCES extractions(id) ON DELETE CASCADE,
  extraction_version INTEGER NOT NULL,
  action VARCHAR(16) NOT NULL CHECK (action IN ('approved', 'rejected')),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT,
  acknowledged_issue_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approvals_doc ON approvals(document_id, created_at DESC);
