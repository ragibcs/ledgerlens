-- Migration 004: Auth session hardening & server-side token revocation (LL-S01, LL-S03)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
