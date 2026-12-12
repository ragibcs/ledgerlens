from __future__ import annotations

import pytest

from app import main as main_module


@pytest.fixture(autouse=True)
def _isolate_processing_env(monkeypatch: pytest.MonkeyPatch):
    """Ensure local workspace .env INTERNAL_API_TOKEN does not leak into unit tests."""
    monkeypatch.setenv("INTERNAL_API_TOKEN", "")
    monkeypatch.setattr(main_module.settings, "internal_api_token", "")
    yield
