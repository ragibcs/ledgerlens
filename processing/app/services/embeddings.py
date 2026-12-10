from __future__ import annotations

import hashlib
import math
import re

import httpx

from app.config import Settings, get_settings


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
                features.append((f"g:{tok[i:i+3]}", 0.5))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=8).digest()
        idx = int.from_bytes(digest[:4], "little") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vec[idx] += sign * weight

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [round(v / norm, 6) for v in vec]
    return vec


async def embed_texts(texts: list[str], settings: Settings | None = None) -> tuple[str, int, list[list[float]]]:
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

    if provider == "gemini" and cfg.gemini_api_key:
        vecs: list[list[float]] = []
        async with httpx.AsyncClient(timeout=cfg.llm_timeout_seconds) as client:
            for txt in texts:
                resp = await client.post(
                    "https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent",
                    params={"key": cfg.gemini_api_key},
                    json={"content": {"parts": [{"text": txt[:8000]}]}},
                )
                resp.raise_for_status()
                vecs.append(resp.json()["embedding"]["values"])
        return "gemini", len(vecs[0]) if vecs else cfg.embedding_dimension, vecs

    dim = cfg.embedding_dimension
    return "local_hash", dim, [_local_hash_embed(t, dim) for t in texts]
