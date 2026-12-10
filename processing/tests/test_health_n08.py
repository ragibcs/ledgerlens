from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app, settings


def test_n08_health_hides_providers_anonymously_and_shows_with_internal_token(monkeypatch) -> None:
    monkeypatch.setattr(settings, "internal_api_token", "secret-tok-n08")
    client = TestClient(app)

    anon = client.get("/health")
    assert anon.status_code == 200
    assert anon.json() == {"status": "ok"}
    assert "providers" not in anon.json()

    authed = client.get("/health", headers={"X-Internal-Token": "secret-tok-n08"})
    assert authed.status_code == 200
    assert "providers" in authed.json()

    prov_anon = client.get("/providers")
    assert prov_anon.status_code == 401
