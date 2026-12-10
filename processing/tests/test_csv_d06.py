from __future__ import annotations

from app.services.parsers import parse_document_bytes


def test_semicolon_csv_parses_multiple_columns() -> None:
    csv_bytes = b"invoice_number;supplier;total;currency\nINV-901;Acme GmbH;1.234,56;EUR\n"
    res = parse_document_bytes(csv_bytes, filename="eu_invoices.csv")
    assert res.source_type == "csv"
    assert len(res.spreadsheet_rows) == 1
    row = res.spreadsheet_rows[0]
    assert row["invoice_number"] == "INV-901"
    assert row["supplier"] == "Acme GmbH"
    assert row["currency"] == "EUR"
