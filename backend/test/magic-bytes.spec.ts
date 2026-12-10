import {
  InvalidFileTypeError,
  detectMimeByMagicBytes,
  sanitizeFilename,
} from '../src/common/utils/magic-bytes.util';

describe('magic-bytes utility', () => {
  it('identifies valid PDF, PNG, JPEG, TIFF, and CSV buffers', () => {
    expect(detectMimeByMagicBytes(Buffer.from('%PDF-1.7\n...'), 'a.pdf')).toBe('application/pdf');
    expect(
      detectMimeByMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'a.png'),
    ).toBe('image/png');
    expect(detectMimeByMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'a.jpg')).toBe('image/jpeg');
    expect(detectMimeByMagicBytes(Buffer.from([0x49, 0x49, 0x2a, 0x00]), 'a.tif')).toBe('image/tiff');
    expect(detectMimeByMagicBytes(Buffer.from('invoice_no,total\nINV-1,100.00\n'), 'a.csv')).toBe('text/csv');
  });

  it('rejects disguised executable or empty file even with .pdf extension', () => {
    expect(() => detectMimeByMagicBytes(Buffer.alloc(0), 'empty.pdf')).toThrow(InvalidFileTypeError);
    expect(() =>
      detectMimeByMagicBytes(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01]), 'evil.pdf'),
    ).toThrow(InvalidFileTypeError);
  });

  it('sanitizes path traversal and unsafe characters from filenames', () => {
    expect(sanitizeFilename('../../../etc/passwd')).toBe('passwd');
    expect(sanitizeFilename('Invoice #2291 (Final).pdf')).toBe('Invoice_2291_Final_.pdf');
  });
});
