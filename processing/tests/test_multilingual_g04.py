from __future__ import annotations

from app.services.segmenter import classify_text


def test_g04_classifies_bengali_and_arabic_invoices() -> None:
    ben = "পদ্মা ট্রেডার্স\nচালান\nবিল নং: INV-901\nভ্যাট ৫%: ২০০.০০\nমোট টাকা: ৪২০০.০০"
    cls_bn, conf_bn = classify_text(ben)
    assert cls_bn == "invoice"
    assert conf_bn >= 0.6

    ara = "شركة النور للتجارة\nفاتورة\nرقم الفاتورة: 8821\nضريبة القيمة المضافة: 50.00\nالمجموع: 1050.00"
    cls_ar, conf_ar = classify_text(ara)
    assert cls_ar == "invoice"
    assert conf_ar >= 0.6
