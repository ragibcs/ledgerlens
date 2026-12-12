/**
 * Ledgerlight runs without sign-in. Every write (upload, edit, approve, delete) is attributed to this
 * single built-in actor so the audit trail and foreign keys stay intact. The matching row is created by
 * migration 006_system_user.sql.
 */
export const SYSTEM_USER_ID = '00000000-0000-4000-8000-000000000001';
export const SYSTEM_USER_EMAIL = 'system@ledgerlight.local';
export const SYSTEM_USER_NAME = 'Reviewer';
