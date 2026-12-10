# Security Policy — Ledgerlight

## Supported Deployment Model

- For production deployments, always use the production Compose overlay:
  ```bash
  docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
  ```
- Never expose PostgreSQL (`5432`), Redis (`6379`), Qdrant (`6333`), or the Python Processing Service (`8000`) to public networks.
- Set strong random values (>= 32 chars) for `JWT_SECRET`, `INTERNAL_API_TOKEN`, `METRICS_TOKEN`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `QDRANT_API_KEY`, and `SEED_ADMIN_PASSWORD`.

## Reporting a Vulnerability

Please report security issues privately to the repository maintainers rather than opening a public issue. Include reproduction steps, affected component (`backend`, `processing`, or `frontend`), and impact.

## License Notice

This repository is licensed under **PolyForm Noncommercial License 1.0.0**, which restricts commercial use. Commercial deployments require explicit licensing approval from the copyright holder.
