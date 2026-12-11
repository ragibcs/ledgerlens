/**
 * Consistent user-facing formatting and product vocabulary (planv2.md Phase 0 & Phase 1).
 */

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTime(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const dt = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  const diffSec = Math.round((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return dt.toLocaleDateString();
}

export const SEARCH_MODE_DESCRIPTIONS: Record<'keyword' | 'semantic' | 'hybrid', string> = {
  keyword: 'Matches exact words, invoice numbers, and supplier names in PostgreSQL.',
  semantic: 'Finds conceptually similar text using vector embeddings in Qdrant.',
  hybrid: 'Combines exact keyword hits and semantic meaning using Reciprocal Rank Fusion.',
};

export const SUPPORTED_EXTENSIONS = new Set([
  'pdf',
  'jpg',
  'jpeg',
  'png',
  'tif',
  'tiff',
  'xlsx',
  'xls',
  'csv',
]);

export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024;
export const MAX_BATCH_FILES = 20;
