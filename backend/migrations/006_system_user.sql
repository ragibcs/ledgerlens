-- Migration 006: Single built-in actor (the app no longer has sign-in).
-- The row is non-loginable (no valid password hash, is_active = FALSE) and exists only so that
-- uploaded_by / approved_by / audit_log foreign keys keep working.
INSERT INTO users (id, email, password_hash, full_name, role, is_active, must_change_password)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'system@ledgerlight.local',
  '!disabled',
  'Reviewer',
  'admin',
  FALSE,
  FALSE
)
ON CONFLICT DO NOTHING;
