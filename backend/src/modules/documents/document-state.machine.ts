import { ConflictException } from '@nestjs/common';

export type DocumentStatus =
  | 'queued'
  | 'processing'
  | 'completed'
  | 'needs_review'
  | 'approved'
  | 'rejected'
  | 'failed';

const ALLOWED_TRANSITIONS: Record<DocumentStatus, Set<DocumentStatus>> = {
  queued: new Set(['processing', 'failed']),
  processing: new Set(['needs_review', 'completed', 'failed']),
  needs_review: new Set(['approved', 'rejected', 'needs_review', 'completed', 'queued']),
  completed: new Set(['approved', 'rejected', 'needs_review', 'queued']),
  approved: new Set(['queued']),
  rejected: new Set(['queued']),
  failed: new Set(['queued']),
};

export function canTransition(from: DocumentStatus, to: DocumentStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function assertValidTransition(from: DocumentStatus, to: DocumentStatus): void {
  if (!canTransition(from, to)) {
    throw new ConflictException({
      code: 'INVALID_STATE_TRANSITION',
      message: `Cannot transition document from '${from}' to '${to}'.`,
      details: { from, to },
    });
  }
}
