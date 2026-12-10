# ADR-001: Ledgerlight Core Architecture & Constraints

- **Status**: Accepted
- **Date**: 2026-12-10

## Decisions

1. **Polyglot Microservice Boundary (NestJS + FastAPI)**: NestJS owns auth, RBAC, BullMQ orchestration, PostgreSQL persistence, Decimal validation, and search; Python FastAPI owns CPU-bound PDF/OCR/spreadsheet parsing, multi-LLM routing, grounding verification, and embeddings. Internal traffic is authenticated via `X-Internal-Token`.
2. **Exact Monetary Arithmetic**: Money is represented as `NUMERIC(18,4)` in PostgreSQL, `Decimal` in Python, `decimal.js` in NestJS, and pure decimal strings in the Next.js UI — never IEEE 754 floats.
3. **Tenancy Scope**: Ledgerlight v2 is designed as a **single-tenant** deployment per organization (all authenticated users within a deployment share the ledger, gated by `admin | reviewer | viewer` roles). Multi-tenant SaaS requires adding `org_id` row scoping across every table and Qdrant payload.
4. **Session Security**: JWTs are stored exclusively in `httpOnly` cookies (`ll_session`) with server-side Next.js middleware enforcement and `users.token_version` revocation on logout/password change.
5. **License**: Licensed under **PolyForm Noncommercial 1.0.0** (noncommercial use only; commercial production use requires relicensing by the copyright holder).
