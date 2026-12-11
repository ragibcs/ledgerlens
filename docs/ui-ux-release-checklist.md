# Ledgerlight UI/UX Production Release Checklist

This checklist tracks all acceptance criteria from `planv2.md` (Phases 0–10) for the Ledgerlight Next.js 15 web application (`frontend/`).

## 1. Product Vocabulary & Formatting Standards
- **Entity terms**: `Document` (uploaded file), `Invoice` (extracted financial record or multi-invoice segment), `Review` (human verification step), `Job` (background processing run).
- **Status labels**: `Queued`, `Processing`, `Needs review`, `Completed`, `Approved`, `Rejected`, `Failed`.
- **Search modes**: `Keyword` (exact PostgreSQL matches), `Meaning` (Qdrant semantic embeddings), `Both` (hybrid Reciprocal Rank Fusion).
- **Formatting**:
  - File sizes formatted consistently via `formatBytes()` (`frontend/src/lib/format.ts`).
  - Relative timestamps formatted consistently via `formatRelativeTime()` (`frontend/src/lib/format.ts`).
  - Money formatted using exact string / `BigInt` decimal arithmetic (`frontend/src/lib/money.ts`, zero IEEE 754 floats).

## 2. Role Permission Matrix (Frontend Enforcement)

| Action / Surface | `admin` | `reviewer` | `viewer` |
| --- | :---: | :---: | :---: |
| Overview KPIs, Pipeline, Activity | View + Reprocess all failed | View + Reprocess all failed | View only (no Upload / Reprocess CTA) |
| Upload route & sidebar link | Allowed | Allowed | Hidden in nav; route shows read-only notice |
| Documents list & filters | View + Reprocess + Delete | View + Reprocess (no Delete) | View only (no Add / Reprocess / Delete) |
| Document Review fields & line items | Edit, Save, Approve, Reject, Reprocess, Restore | Edit, Save, Approve, Reject, Reprocess, Restore | Read-only banner; inputs `readOnly`; write controls & shortcuts disabled |
| Search & Filters | Allowed | Allowed | Allowed |
| Jobs history & retry actions | View + Retry + Reprocess all failed | View + Retry + Reprocess all failed | View + Download original only |

## 3. Route-by-Route Acceptance Verification

- **Shared Shell & Primitives (`AppShell.tsx`, `ToastProvider.tsx`, `ConfirmDialog.tsx`)**:
  - [x] Global accessible `aria-live="polite"` toast notifications with dismiss and retry action support.
  - [x] Accessible modal `ConfirmDialog` (`role="dialog"`, `aria-modal="true"`, Escape to close, initial focus on Cancel).
  - [x] Auth hydration guard in `AppShell` shows loading skeleton until `/auth/me` or cached session resolves (prevents flash of protected content).
  - [x] Mobile bottom nav shows `reviewCount` badge on `Docs` tab and respects `env(safe-area-inset-bottom)`.
  - [x] 401 expiry redirects to `/login?reason=expired` with an explanatory banner on `/login`.
- **Overview (`/`)**:
  - [x] Shows relative `Updated Xs ago` freshness indicator and manual `Refresh` button.
  - [x] Clearly distinguishes unavailable (`—`) vs `0` when initial API fetch fails, with inline `Retry`.
  - [x] `Reprocess all` failed wrapped in `ConfirmDialog` and reports exact queued count in a toast.
- **Upload (`/upload`)**:
  - [x] Client-side pre-validation catches empty (`0 B`) files, unsupported formats, files `> 200 MB`, batch duplicates, and batches `> 20` files while keeping valid files ready to submit.
  - [x] `beforeunload` warning active while HTTP upload is in flight.
  - [x] AI provider & model override collapsed under an accessible `<details>` disclosure with clear explanation of `Auto`.
  - [x] Batch summary bar shows live counts (`running`, `ready`, `needs review`, `issue(s)`) and direct `Open first review` link.
  - [x] Stable SSE subscription keyed on active document IDs (no EventSource churn on progress ticks).
- **Documents (`/documents`)**:
  - [x] URL query sync (`status`, `q`, `supplier`, `page`, `sort`) inside `<Suspense>` with 250ms debounced search and stale-response guard (`reqSeqRef`).
  - [x] Distinct UI states: loading skeleton, error state with `Retry`, filtered no-matches with `Clear all filters`, and true empty workspace.
  - [x] Valid HTML5 row layout (no nested `<button>` inside `<Link>`).
  - [x] Permanent deletion guarded by `ConfirmDialog` naming the exact file (shown for `admin` only).
- **Document Review (`/documents/[id]`)**:
  - [x] Explicit save-state pill (`All changes saved`, `Unsaved changes (N)`, `Saving…`, `Saved`, `Save failed`) + `beforeunload` unsaved-changes guard.
  - [x] Multi-invoice segment switching guarded by `ConfirmDialog` when unsaved edits exist.
  - [x] Approval blocked with clear toast prompt if unsaved edits are pending.
  - [x] Line-item editor marks dirty on add/edit/remove, supports row deletion (`aria-label="Remove line item N"`), computes exact-Decimal string line sum (`BigInt`), and stacks cleanly on 390px mobile.
  - [x] Confidence threshold legend (`≥ 85% high · 60–84% review · < 60% low · Manual edit`).
  - [x] Extraction version restore guarded by `ConfirmDialog` explaining new version creation and history preservation.
- **Search (`/search`)**:
  - [x] URL query sync (`q`, `mode`, `supplier`, `date_from`, `date_to`, `needs_review`) inside `<Suspense>` with auto-restore on reload/back-forward.
  - [x] Plain-language explanation under active search mode (`SEARCH_MODE_DESCRIPTIONS`).
  - [x] Inline validation prevents inverted date ranges (`dateFrom > dateTo`), `Clear all` resets filters, stale-response guard prevents race overwrites, and result count announces via `aria-live="polite"`.
- **Jobs (`/jobs`)**:
  - [x] Live queue snapshot clearly separated from permanent event history.
  - [x] Per-document `retryingDocId` disables duplicate retry clicks while queuing.
  - [x] Bulk `Reprocess all failed` guarded by `ConfirmDialog` showing unique failed document count.
  - [x] Plain-English recovery guidance shown above collapsible `<details>` raw technical error strings.

## 4. Verification Commands
Run inside `frontend/`:
```bash
npm run lint
npx tsc --noEmit
npm run build
```
