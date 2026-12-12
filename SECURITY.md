# Security Policy — Ledgerlens

## Supported Deployment Model

- For production deployments, always use the production Compose overlay:
  ```bash
  docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
  ```
- Never expose PostgreSQL (`5432`), Redis (`6379`), Qdrant (`6333`), or the Python Processing Service (`8000`) to public networks.
- Set strong random values (>= 32 chars) for `INTERNAL_API_TOKEN`, `METRICS_TOKEN`, `SETTINGS_ENCRYPTION_KEY`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, and `QDRANT_API_KEY`.
- LLM API keys entered through `/settings` or the first-run setup wizard are encrypted at rest in PostgreSQL (`app_settings`) using **AES-256-GCM** and are never echoed back to the browser in plain text.

## Reporting a Vulnerability

Please report security issues privately to the maintainer at **hasan2305101775@diu.edu.bd** or via [GitHub Security Advisories](https://github.com/ragibcs/ledgerlenslens/security). Include reproduction steps, affected component (`backend`, `processing`, or `frontend`), and impact.

## License Notice

This repository is licensed under **PolyForm Noncommercial License 1.0.0**, which restricts commercial use. Commercial deployments require explicit licensing approval from the copyright holder (`hasan2305101775@diu.edu.bd`).

## Access Control

Ledgerlens ships **without built-in sign-in** for streamlined single-workspace deployment. Restrict network access (VPN, private network, or reverse-proxy basic auth / SSO — see `ops/Caddyfile`). Every write is attributed to the built-in system actor.
