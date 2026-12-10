# Contributing to Ledgerlight

1. Read [agent.md](agent.md) and [plan.md](plan.md) before making changes.
2. Follow **Conventional Commits** (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
3. Every bug fix or feature must include automated tests covering at least one failure case.
4. Run all verification commands before opening a PR:
   ```bash
   cd backend && npm ci && npm run lint && npm test && npm run build
   cd processing && ruff check app tests && pytest -v
   cd frontend && npm ci && npm run lint && npm run build
   ```
5. Never commit `.env` files, real API keys, or fabricated evaluation metrics.
