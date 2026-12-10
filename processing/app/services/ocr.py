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


def _upscale_gray(image: Image.Image, target_min_dim: int = 2000) -> np.ndarray:
    """Convert to grayscale and upscale small/low-res images cleanly for Tesseract LSTM."""
    rgb = np.array(image.convert("RGB"))
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    longest = max(h, w)
    if longest < target_min_dim:
        scale = min(3.0, target_min_dim / float(longest))
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    return gray


def _deskew_if_needed(gray: np.ndarray) -> np.ndarray:
    thresh_inv = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)[1]
    coords = np.column_stack(np.where(thresh_inv > 0))
    if len(coords) > 100:
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle
        if 1.0 < abs(angle) < 15.0:
            (hh, ww) = gray.shape[:2]
            mat = cv2.getRotationMatrix2D((ww // 2, hh // 2), angle, 1.0)
            return cv2.warpAffine(
                gray,
                mat,
                (ww, hh),
                flags=cv2.INTER_CUBIC,
                borderMode=cv2.BORDER_REPLICATE,
            )
    return gray


def preprocess_image_for_ocr(image: Image.Image) -> np.ndarray:
    """Apply grayscale, upscale, denoise, deskew, and adaptive threshold for poor/rotated scans."""
    gray = _upscale_gray(image, target_min_dim=2000)
    denoised = cv2.fastNlMeansDenoising(gray, h=7)
    deskewed = _deskew_if_needed(denoised)
    binarized = cv2.adaptiveThreshold(
        deskewed, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 11
    )
    return binarized


def _tesseract_pass(img_arr: np.ndarray, lang: str, psm: int) -> OcrResult:
    data = pytesseract.image_to_data(
        img_arr,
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
    return OcrResult(text=text, confidence=avg_conf)


def run_ocr(image: Image.Image, lang: str = "eng") -> OcrResult:
    """
    Dual-pass adaptive OCR:
    1. Try clean upscaled grayscale first (best for screenshots & crisp scans where
       aggressive thresholding destroys thin anti-aliased strokes).
    2. If confidence < 0.82, also try denoised/deskewed/binarized + columnar PSM 4
       and return whichever pass achieves higher confidence.
    """
    if pytesseract is None:
        return OcrResult(text="", confidence=0.0)

    try:
        clean_gray = _deskew_if_needed(_upscale_gray(image, target_min_dim=2000))
        best = _tesseract_pass(clean_gray, lang=lang, psm=6)
        if best.confidence >= 0.82 and len(best.text) >= 40:
            return best

        # Try columnar PSM 4 on clean grayscale
        cand_col = _tesseract_pass(clean_gray, lang=lang, psm=4)
        if cand_col.confidence > best.confidence or (
            cand_col.confidence == best.confidence and len(cand_col.text) > len(best.text)
        ):
            best = cand_col
        if best.confidence >= 0.82 and len(best.text) >= 40:
            return best

        # Fallback for noisy/unevenly-lit camera scans: denoised + adaptive threshold
        binarized = preprocess_image_for_ocr(image)
        for psm in (6, 4):
            cand = _tesseract_pass(binarized, lang=lang, psm=psm)
            if cand.confidence > best.confidence or (
                cand.confidence == best.confidence and len(cand.text) > len(best.text)
            ):
                best = cand
        return best
    except Exception as exc:
        logger.warning("Tesseract OCR unavailable or failed: %s", exc)
        return OcrResult(text="", confidence=0.0)
