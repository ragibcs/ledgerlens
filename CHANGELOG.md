# Changelog

## [3.4.0] - 2026-12-13
### Changed
- **Removed authentication**: no login page, JWT, roles, cookies or seeded admin. All writes are attributed to a built-in actor (migration `006_system_user.sql`). Run behind a trusted network or reverse-proxy auth.
- **Light & dark themes**: CSS-variable design tokens, Light / Dark / System toggle (persisted, no flash on load), WCAG AA contrast in both.
- Sidebar now shows live queue status and the review badge on every page; upload batch limit aligned with the API (25 files); `ApiError` with clear offline message.

## [2.1.0] - 2026-12-10
### Added
- Production hardening: non-root Dockerfiles with `tini` & `HEALTHCHECK`, Caddy TLS reverse proxy (`ops/Caddyfile`), standalone `worker` service in `docker-compose.prod.yml`, Dependabot, Prettier, and expanded GitHub Actions CI.
- Parallel page-batch fan-out with page-level resume (`LL-R01`), job priority by page count, and DLQ inspection (`GET /api/v1/jobs/dlq`).
- Multilingual invoice classification (English, Bengali, Arabic) & adaptive Tesseract PSM (`LL-G04`), plus explicit `truncated` flag (`LL-R06`).
- `DELETE /api/v1/documents/:id` with `audit_log` & Qdrant cleanup (`LL-S10`), `POST /api/v1/documents/bulk-approve`, and CSV-injection-safe `GET /api/v1/documents/export` (`LL-U06`).
- `ops/alerts.yml`, `ops/runbook.md`, `docs/adr/001-architecture.md`, `CONTRIBUTING.md`, `frontend/src/app/loading.tsx`, same-origin `/api/v1` proxy rewrite, and WCAG focus/reduced-motion CSS.

## [2.0.0] - 2026-12-10
- Phase 0 (`LL-B01`–`B05`), Phase 1 (`LL-D01`–`D07`), cookie-based auth (`LL-S01`, `S03`), internal token auth (`LL-S02`), strict grounding & locale ambiguity (`LL-G01`, `G02`), CTE keyword search ranking (`LL-Q01`), and dirty-field review protection (`LL-U01`).

## [1.0.0] - 2026-12-10
- Initial full-stack release of Ledgerlight.
