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


def _upscale_gray(image: Image.Image, target_min_dim: int = 2400) -> np.ndarray:
    """Convert to grayscale, upscale small/low-res images cleanly, and add white margin padding."""
    rgb = np.array(image.convert("RGB"))
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    h, w = gray.shape
    longest = max(h, w)
    if longest < target_min_dim:
        scale = min(3.5, target_min_dim / float(longest))
        gray = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_LANCZOS4)
    # 24px white margin improves Tesseract LSTM edge-character recognition
    padded = cv2.copyMakeBorder(gray, 24, 24, 24, 24, cv2.BORDER_CONSTANT, value=255)
    return padded


def _rotate_gray(gray: np.ndarray, angle_deg: float) -> np.ndarray:
    """Rotate grayscale image counter-clockwise by angle_deg with white border fill."""
    h, w = gray.shape[:2]
    mat = cv2.getRotationMatrix2D((w / 2.0, h / 2.0), angle_deg, 1.0)
    return cv2.warpAffine(
        gray,
        mat,
        (w, h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=255,
    )


def _estimate_skew_angle(gray: np.ndarray, max_angle: float = 12.0) -> float:
    """
    Estimate text baseline skew via horizontal projection-profile variance maximization.
    Unlike minAreaRect (which is biased by invoice whitespace/layout geometry and differs
    across OpenCV versions), row-sum variance peaks sharply when text lines are horizontal.
    Returns the counter-clockwise correction angle in degrees.
    """
    h, w = gray.shape[:2]
    scale = min(1.0, 800.0 / float(max(h, w)))
    small = (
        cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        if scale < 1.0
        else gray
    )
    _, inv = cv2.threshold(small, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    if int(np.count_nonzero(inv)) < 80:
        return 0.0

    sh, sw = inv.shape[:2]
    center = (sw / 2.0, sh / 2.0)

    def score_angle(deg: float) -> float:
        if deg == 0.0:
            rot = inv
        else:
            mat = cv2.getRotationMatrix2D(center, deg, 1.0)
            rot = cv2.warpAffine(inv, mat, (sw, sh), flags=cv2.INTER_NEAREST, borderValue=0)
        row_sums = np.sum(rot > 0, axis=1, dtype=np.float64)
        return float(np.var(row_sums))

    base_score = score_angle(0.0)
    # Coarse search: -max_angle to +max_angle in 1.0 deg steps
    best_angle = 0.0
    best_score = base_score
    for deg_i in range(int(-max_angle), int(max_angle) + 1):
        if deg_i == 0:
            continue
        sc = score_angle(float(deg_i))
        if sc > best_score:
            best_score = sc
            best_angle = float(deg_i)

    # Fine search around best coarse angle in 0.25 deg steps
    for step in (-0.75, -0.5, -0.25, 0.25, 0.5, 0.75):
        cand = best_angle + step
        if abs(cand) > max_angle:
            continue
        sc = score_angle(cand)
        if sc > best_score:
            best_score = sc
            best_angle = cand

    # Only deskew if rotation meaningfully sharpens horizontal text line peaks (>= 8% gain)
    if abs(best_angle) < 0.4 or best_score < base_score * 1.08:
        return 0.0
    return best_angle


def _deskew_if_needed(gray: np.ndarray) -> np.ndarray:
    angle = _estimate_skew_angle(gray, max_angle=12.0)
    if angle != 0.0:
        return _rotate_gray(gray, angle)
    return gray


def _sharpen_gray(gray: np.ndarray) -> np.ndarray:
    """Unsharp masking + gentle contrast stretch to restore soft/blurred scan strokes."""
    norm = cv2.normalize(gray, None, 0, 255, cv2.NORM_MINMAX)  # type: ignore[call-overload]
    blurred = cv2.GaussianBlur(norm, (0, 0), sigmaX=1.2)
    sharpened = cv2.addWeighted(norm, 1.6, blurred, -0.6, 0)
    return sharpened


def preprocess_image_for_ocr(image: Image.Image) -> np.ndarray:
    """Apply grayscale, upscale, denoise, deskew, and adaptive threshold for poor/rotated scans."""
    gray = _upscale_gray(image, target_min_dim=2400)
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


def _pick_better(a: OcrResult, b: OcrResult) -> OcrResult:
    if b.confidence > a.confidence:
        return b
    if b.confidence == a.confidence and len(b.text) > len(a.text):
        return b
    return a


def run_ocr(image: Image.Image, lang: str = "eng") -> OcrResult:
    """
    Multi-pass adaptive OCR:
    1. Clean LANCZOS4-upscaled deskewed grayscale (best for crisp screenshots & clean scans).
    2. Unsharp-masked contrast-stretched grayscale (restores blurred/low-DPI scans).
    3. Denoised + adaptive Gaussian threshold fallback (for shadowed/uneven camera photos).
    Returns whichever pass achieves the highest genuine Tesseract word confidence.
    """
    if pytesseract is None:
        return OcrResult(text="", confidence=0.0)

    try:
        clean_gray = _deskew_if_needed(_upscale_gray(image, target_min_dim=2400))
        best = _tesseract_pass(clean_gray, lang=lang, psm=6)
        if best.confidence >= 0.94 and len(best.text) >= 40:
            return best

        # Pass 2: sharpened + contrast-stretched grayscale (great for slightly blurred scans)
        sharp_gray = _sharpen_gray(clean_gray)
        best = _pick_better(best, _tesseract_pass(sharp_gray, lang=lang, psm=6))
        if best.confidence >= 0.94 and len(best.text) >= 40:
            return best

        # Try columnar layout PSM 4 on clean & sharpened grayscale
        best = _pick_better(best, _tesseract_pass(clean_gray, lang=lang, psm=4))
        best = _pick_better(best, _tesseract_pass(sharp_gray, lang=lang, psm=4))
        if best.confidence >= 0.90 and len(best.text) >= 40:
            return best

        # Pass 3: denoised + adaptive threshold fallback for uneven lighting / noisy camera photos
        binarized = preprocess_image_for_ocr(image)
        for psm in (6, 4):
            best = _pick_better(best, _tesseract_pass(binarized, lang=lang, psm=psm))
        return best
    except Exception as exc:
        logger.warning("Tesseract OCR unavailable or failed: %s", exc)
        return OcrResult(text="", confidence=0.0)
