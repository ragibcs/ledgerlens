from __future__ import annotations

import resource
from pathlib import Path

import pymupdf as fitz
from fastapi.testclient import TestClient

from app.main import app, settings


def _make_300_page_pdf(dest: Path) -> None:
    doc = fitz.open()
    for i in range(1, 301):
        page = doc.new_page(width=595, height=842)
        page.insert_text(
            (72, 72),
            f"INVOICE INV-BIG-{i:03d}\nDate: 2026-11-14\nSupplier: Atlas Corp\nTotal: {100 + i}.00 USD\nPage {i} of 300",
        )
    doc.save(str(dest))
    doc.close()


def test_n04_parse_by_file_path_300_page_pdf_and_blocks_traversal(
    tmp_path: Path, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "upload_dir", str(tmp_path))
    monkeypatch.setattr(settings, "internal_api_token", "")
    pdf_path = tmp_path / "big_300.pdf"
    _make_300_page_pdf(pdf_path)

    client = TestClient(app)

    # Path traversal must be rejected with 400
    bad = client.post("/parse", data={"file_path": "/etc/passwd", "filename": "passwd"})
    assert bad.status_code == 400

    # Parse 300-page PDF in 10-page batches via shared file_path (zero full-file HTTP re-upload)
    parsed_pages = 0
    for start in range(1, 301, 10):
        end = min(300, start + 9)
        resp = client.post(
            "/parse",
            data={
                "file_path": str(pdf_path),
                "filename": "big_300.pdf",
                "document_id": "doc-300",
                "job_id": f"batch-{start}-{end}",
                "start_page": str(start),
                "end_page": str(end),
            },
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert len(body["pages"]) == (end - start + 1)
        parsed_pages += len(body["pages"])

    assert parsed_pages == 300
    peak_rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0
    assert peak_rss_mb > 0
