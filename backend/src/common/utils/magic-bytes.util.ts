import * as path from 'path';

export class InvalidFileTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFileTypeError';
  }
}

export function sanitizeFilename(original: string): string {
  const base = path.basename(original || 'document');
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+|[._]+$/g, '');
  return (cleaned || 'document').slice(0, 200);
}

/**
 * Validate file format strictly by magic bytes (never trust extension or client MIME header).
 */
export function detectMimeByMagicBytes(buf: Buffer, filename = ''): string {
  if (!buf || buf.length < 4) {
    throw new InvalidFileTypeError('File is empty or too small.');
  }

  // PDF: %PDF-
  if (buf.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    return 'application/pdf';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // TIFF: II*\0 or MM\0*
  if (
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
  ) {
    return 'image/tiff';
  }

  // XLS (OLE2): D0 CF 11 E0 A1 B1 1A E1
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))
  ) {
    return 'application/vnd.ms-excel';
  }

  // XLSX (ZIP container with OOXML signatures)
  if (buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07)) {
    const asLatin = buf.toString('latin1');
    if (asLatin.includes('xl/') || asLatin.includes('[Content_Types].xml')) {
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    }
    throw new InvalidFileTypeError(`ZIP file '${sanitizeFilename(filename)}' is not a valid XLSX workbook.`);
  }

  // CSV: printable text without NUL bytes, not HTML/SVG/XML/script markup, with delimiter in first line
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  if (!sample.includes(0x00)) {
    const text = sample.toString('utf8');
    const headLower = text.trimStart().toLowerCase();
    if (
      headLower.startsWith('<!doctype') ||
      headLower.startsWith('<html') ||
      headLower.startsWith('<svg') ||
      headLower.startsWith('<script') ||
      headLower.startsWith('<?xml')
    ) {
      throw new InvalidFileTypeError(
        `Markup/script content rejected for '${sanitizeFilename(filename)}'.`,
      );
    }
    const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
    if (firstLine && (firstLine.includes(',') || firstLine.includes(';') || firstLine.includes('\t'))) {
      return 'text/csv';
    }
  }

  throw new InvalidFileTypeError(
    `Unsupported file format detected by magic bytes for '${sanitizeFilename(filename)}'.`,
  );
}
