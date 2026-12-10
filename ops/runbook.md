# Ledgerlight Operations Runbook

## 1. Production Deployment

```bash
cp .env.example .env
# Populate strong random secrets (>=32 chars):
# JWT_SECRET, INTERNAL_API_TOKEN, METRICS_TOKEN, POSTGRES_PASSWORD,
# REDIS_PASSWORD, QDRANT_API_KEY, SEED_ADMIN_PASSWORD
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

Verify readiness:
```bash
docker compose exec backend wget -qO- http://localhost:4000/api/v1/health/ready
```

## 2. Backup & Restore Drill

### PostgreSQL
```bash
# Backup
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > backup-$(date +%Y%m%d).sql.gz

# Restore (onto staging / fresh volume)
gunzip -c backup-YYYYMMDD.sql.gz | docker compose exec -T postgres psql -U "$POSTGRES_USER" "$POSTGRES_DB"
```

### Qdrant Snapshot
```bash
curl -X POST "http://qdrant:6333/collections/ledgerlight_chunks/snapshots" -H "api-key: $QDRANT_API_KEY"
```

### Upload Storage
Back up the `upload_storage` Docker volume (or S3 bucket) on the same cadence as PostgreSQL.

## 3. Secret Rotation

1. Generate a new `JWT_SECRET`, `INTERNAL_API_TOKEN`, or `METRICS_TOKEN`.
2. Update `.env` / secret store and perform a rolling restart (`docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d`).
3. Rotating `JWT_SECRET` invalidates all active `ll_session` cookies; users will be prompted to sign in again.

## 4. Incident Recovery

- **Stuck Queue / Dead-Letter Jobs**: Inspect `GET /api/v1/jobs/dlq`, check worker logs (`docker compose logs -f worker`), and trigger `POST /api/v1/jobs/reprocess-failed` once upstream LLM/DB is healthy.
- **LLM Provider Outage**: Switch `LLM_PROVIDER` or reorder `LLM_FALLBACK_ORDER` in `.env` (e.g., `gemini,groq,anthropic,openai,openai_compatible,heuristic`) and restart `processing`.
- **Qdrant Outage**: Extraction continues unaffected (`documents.index_status = 'failed'`), and `/search` automatically falls back to PostgreSQL keyword search with `degraded: ['semantic']`.
