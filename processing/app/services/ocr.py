from __future__ import annotations

import logging
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image

try:
    import pytesseract
except ImportError:  # pragma: no cover
    pytesseract = None  # type: ignore[assignment]

logger = logging.getLogger(__name__)


@dataclass
class OcrResult:
    text: str
    confidence: float


def preprocess_image_for_ocr(image: Image.Image) -> np.ndarray:
    """Apply grayscale, denoise, deskew, and adaptive threshold for poor/rotated scans."""
    rgb = np.array(image.convert("RGB"))
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)

    # Upscale small images for cleaner character recognition
    h, w = gray.shape
    if max(h, w) < 1200:
        scale = 1200.0 / max(h, w)
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)

    # Fast non-local means / bilateral denoising while preserving sharp edges
    denoised = cv2.fastNlMeansDenoising(gray, h=10)

    # Deskew using minimum-area bounding box of foreground pixels
    thresh_inv = cv2.threshold(denoised, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
    coords = np.column_stack(np.where(thresh_inv > 0))
    if len(coords) > 100:
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle
        if 0.5 < abs(angle) < 15.0:
            (hh, ww) = denoised.shape[:2]
            center = (ww // 2, hh // 2)
            mat = cv2.getRotationMatrix2D(center, angle, 1.0)
            denoised = cv2.warpAffine(
                denoised,
                mat,
                (ww, hh),
                flags=cv2.INTER_CUBIC,
                borderMode=cv2.BORDER_REPLICATE,
            )

    # Adaptive Gaussian threshold for uneven lighting
    binarized = cv2.adaptiveThreshold(
        denoised, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11
    )
    return binarized


def run_ocr(image: Image.Image, lang: str = "eng") -> OcrResult:
    """Run Tesseract OCR on a preprocessed PIL image, returning text + mean confidence [0, 1]."""
    processed = preprocess_image_for_ocr(image)
    if pytesseract is None:
        return OcrResult(text="", confidence=0.0)

    try:
        # LL-G04: Adaptive PSM — try PSM 6 first, fallback to PSM 4 (columnar) if low confidence
        best_text = ""
        best_conf = 0.0
        for psm in (6, 4):
            data = pytesseract.image_to_data(
                processed,
                lang=lang,
                config=f"--oem 3 --psm {psm}",
                output_type=pytesseract.Output.DICT,
            )
            confs: list[float] = []
            lines_by_key: dict[tuple[int, int, int], list[str]] = {}
            for i, raw_text in enumerate(data.get("text", [])):
                token = (raw_text or "").strip()
                if not token:
                    continue
                conf_val = float(data["conf"][i])
                if conf_val >= 0:
                    confs.append(conf_val / 100.0)
                key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
                lines_by_key.setdefault(key, []).append(token)

            text = "\n".join(" ".join(tokens) for tokens in lines_by_key.values()).strip()
            avg_conf = round(sum(confs) / len(confs), 4) if confs else 0.0
            if avg_conf > best_conf or (avg_conf == best_conf and len(text) > len(best_text)):
                best_text, best_conf = text, avg_conf
            if best_conf >= 0.65 and len(best_text) >= 40:
                break
        return OcrResult(text=best_text, confidence=best_conf)
    except Exception as exc:
        logger.warning("Tesseract OCR unavailable or failed: %s", exc)
        return OcrResult(text="", confidence=0.0)
