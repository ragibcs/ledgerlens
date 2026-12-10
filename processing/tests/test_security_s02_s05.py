from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.magic import UnsupportedFileTypeError, detect_mime_from_bytes

client = TestClient(app)


def test_s05_rejects_html_with_commas_disguised_as_csv() -> None:
    html_payload = b"<!DOCTYPE html><html><body>a,b,c<script>alert(1)</script></body></html>"
    with pytest.raises(UnsupportedFileTypeError):
        detect_mime_from_bytes(html_payload, filename="evil.csv")


def test_s02_internal_token_blocks_unauthenticated_extract(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.config import get_settings

    monkeypatch.setenv("INTERNAL_API_TOKEN", "super-secret-internal-token")
    get_settings.cache_clear()
    try:
        resp = client.post("/extract", json={"text": "INVOICE No. 123"})
        assert resp.status_code == 401
        assert resp.json()["error"]["code"] == "INTERNAL_AUTH_REQUIRED"

        resp_ok = client.post(
            "/extract",
            headers={"X-Internal-Token": "super-secret-internal-token"},
            json={"text": "Meeting Minutes\nTable of Contents\nPrivacy Policy"},
        )
        assert resp_ok.status_code == 200
    finally:
        monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
        get_settings.cache_clear()
