from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_and_providers() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body == {"status": "ok"}

    prov = client.get("/providers")
    assert prov.status_code == 200
    names = {p["name"] for p in prov.json()["providers"]}
    assert {"anthropic", "openai", "gemini", "groq", "openai_compatible", "heuristic"} <= names


def test_extract_endpoint_skips_non_invoice() -> None:
    resp = client.post(
        "/extract",
        json={
            "document_id": "doc-1",
            "text": "Meeting Minutes\nTable of Contents\nPrivacy Policy review for Q4.",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["document_class"] == "non_invoice"
    assert body["provider_used"] == "classifier_skip"


def test_parse_endpoint_rejects_bad_magic_bytes() -> None:
    resp = client.post(
        "/parse",
        files={"file": ("evil.pdf", b"\x00\x00\x00\x00notapdf", "application/pdf")},
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"


def test_embed_endpoint_returns_normalized_vectors() -> None:
    resp = client.post(
        "/embed", json={"texts": ["Atlas Freight invoice 4490 USD", "Northwind Traders"]}
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["dimension"] == 384
    assert len(body["vectors"]) == 2
    assert len(body["vectors"][0]) == 384
