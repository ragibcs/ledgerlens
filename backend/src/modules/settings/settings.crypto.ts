import * as crypto from 'crypto';

const ALGO = 'aes-256-gcm';
const IV_LEN = 12;
const VERSION_PREFIX = 'v1:';

function deriveKey(secretMaterial: string): Buffer {
  return crypto.createHash('sha256').update(secretMaterial, 'utf8').digest();
}

export function resolveEncryptionSecret(): string {
  return (
    process.env.SETTINGS_ENCRYPTION_KEY?.trim() ||
    process.env.INTERNAL_API_TOKEN?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    'ledgerlens-local-dev-settings-key'
  );
}

export function encryptJson(payload: unknown, secret = resolveEncryptionSecret()): string {
  const key = deriveKey(secret);
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptJson<T>(ciphertext: string, secret = resolveEncryptionSecret()): T {
  if (!ciphertext.startsWith(VERSION_PREFIX)) {
    throw new Error('Unsupported encrypted payload version');
  }
  const parts = ciphertext.slice(VERSION_PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted settings payload');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveKey(secret);
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export function maskApiKey(key?: string | null): string | null {
  const trimmed = (key || '').trim();
  if (!trimmed) return null;
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}
