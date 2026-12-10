from __future__ import annotations

import hashlib
import logging
import math
import re

import httpx

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)
_ST_MODEL_CACHE: dict[str, object] = {}


def _local_hash_embed(text: str, dim: int = 384) -> list[float]:
    """
    Deterministic L2-normalized token + character trigram projection embedding.
    Provides fast, zero-dependency semantic & fuzzy similarity offline.
    """
    vec = [0.0] * dim
    normalized = re.sub(r"[^a-z0-9\s]", " ", text.lower())
    tokens = [t for t in normalized.split() if len(t) >= 2]
    features: list[tuple[str, float]] = []
    for tok in tokens:
        features.append((f"w:{tok}", 2.0))
        if len(tok) >= 3:
            for i in range(len(tok) - 2):
                features.append((f"g:{tok[i : i + 3]}", 0.5))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


async def embed_texts(
    texts: list[str],
    settings: Settings | None = None,
    input_type: str = "passage",
) -> tuple[str, int, list[list[float]]]:
    cfg = settings or get_settings()
    provider = cfg.embedding_provider.strip().lower()

    if provider == "openai" and cfg.openai_api_key:
        async with httpx.AsyncClient(timeout=cfg.llm_timeout_seconds) as client:
            resp = await client.post(
                "https://api.openai.com/v1/embeddings",
                headers={"authorization": f"Bearer {cfg.openai_api_key}"},
                json={"model": cfg.openai_embedding_model, "input": texts},
            )
            resp.raise_for_status()
            data = resp.json()["data"]
            vecs = [item["embedding"] for item in sorted(data, key=lambda x: x["index"])]
            return "openai", len(vecs[0]) if vecs else cfg.embedding_dimension, vecs

    if provider == "openai_compatible" and cfg.openai_compatible_base_url:
        url = cfg.openai_compatible_base_url.rstrip("/") + "/embeddings"
        headers: dict[str, str] = {"content-type": "application/json"}
        if cfg.openai_compatible_api_key:
            headers["authorization"] = f"Bearer {cfg.openai_compatible_api_key}"
        async with httpx.AsyncClient(timeout=cfg.llm_timeout_seconds) as client:
            resp = await client.post(
                url,
                headers=headers,
                json={"model": cfg.openai_embedding_model or "nomic-embed-text", "input": texts},
            )
            resp.raise_for_status()
            data = resp.json()["data"]
            vecs = [item["embedding"] for item in sorted(data, key=lambda x: x["index"])]
            return "openai_compatible", len(vecs[0]) if vecs else cfg.embedding_dimension, vecs

    if provider == "gemini" and cfg.gemini_api_key:
        gemini_vecs: list[list[float]] = []
        async with httpx.AsyncClient(timeout=cfg.llm_timeout_seconds) as client:
            for txt in texts:
                resp = await client.post(
                    "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent",
                    headers={
                        "x-goog-api-key": cfg.gemini_api_key,
                        "content-type": "application/json",
                    },
                    json={"content": {"parts": [{"text": txt[:8000]}]}},
                )
                resp.raise_for_status()
                gemini_vecs.append(resp.json()["embedding"]["values"])
        return (
            "gemini",
            len(gemini_vecs[0]) if gemini_vecs else cfg.embedding_dimension,
            gemini_vecs,
        )

    if provider == "sentence_transformers":
        try:
            from sentence_transformers import SentenceTransformer  # type: ignore[import-not-found]

            model_name = "intfloat/multilingual-e5-small"
            if model_name not in _ST_MODEL_CACHE:
                _ST_MODEL_CACHE[model_name] = SentenceTransformer(model_name)
            st_model = _ST_MODEL_CACHE[model_name]
            prefix = "query: " if input_type == "query" else "passage: "
            prefixed = [f"{prefix}{t}" for t in texts]
            encoded = st_model.encode(prefixed, normalize_embeddings=True)  # type: ignore[attr-defined]
            vecs = [[round(float(x), 6) for x in row] for row in encoded]
            return "sentence_transformers", len(vecs[0]) if vecs else cfg.embedding_dimension, vecs
        except Exception as exc:
            logger.warning(
                "sentence_transformers unavailable (%s); falling back to local_hash", exc
            )

    dim = cfg.embedding_dimension
    return "local_hash", dim, [_local_hash_embed(t, dim) for t in texts]
