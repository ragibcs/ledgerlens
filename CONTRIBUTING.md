# Contributing to Ledgerlens

Thank you for your interest in **Ledgerlens**! Please note that this repository is licensed under the **PolyForm Noncommercial License 1.0.0** (see [LICENSE](LICENSE)).

## Guidelines

1. Review [docs/architecture.md](docs/architecture.md) and [SECURITY.md](SECURITY.md) before making architectural changes.
2. Follow **Conventional Commits** (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
3. Every bug fix or new feature should include automated tests covering both happy paths and failure cases.
4. Run all verification checks locally before opening a pull request:
   ```bash
   # Backend (NestJS)
   cd backend && npm ci && npm run lint && npm test && npm run build

   # Processing Service (FastAPI / Python)
   cd processing && ruff check app tests && ruff format --check app tests && mypy app --ignore-missing-imports && pytest -v

   # Frontend (Next.js)
   cd frontend && npm ci && npm run lint && npm run build
   ```
5. Never commit `.env` files, real API keys, customer invoices, or fabricated benchmark metrics.
