import * as crypto from 'crypto';

export type UserRole = 'admin' | 'reviewer' | 'viewer';

export interface SessionPayload {
  sub: string;
  email: string;
  role: UserRole;
  typ: 'access' | 'refresh';
  iat: number;
  exp: number;
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(password, salt, KEY_LEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
    const expected = Buffer.from(hexDigest, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(str: string): Buffer {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export function deriveSigningSecret(rawSecret?: string): Buffer {
  const seed =
    (rawSecret && rawSecret.trim()) ||
    process.env.AUTH_SECRET ||
    process.env.SETTINGS_ENCRYPTION_KEY ||
    process.env.INTERNAL_API_TOKEN ||
    'ledgerlens-local-dev-auth-secret-do-not-use-in-prod';
  return crypto.createHash('sha256').update(`ledgerlens-jwt-v2:${seed}`).digest();
}

export function signSessionToken(
  payload: Omit<SessionPayload, 'iat' | 'exp'>,
  ttlSeconds: number,
  rawSecret?: string,
): string {
  const now = Math.floor(Date.now() / 1000);
  const full: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64UrlEncode(JSON.stringify(full));
  const sig = crypto
    .createHmac('sha256', deriveSigningSecret(rawSecret))
    .update(`${header}.${body}`)
    .digest();
  return `${header}.${body}.${base64UrlEncode(sig)}`;
}

export function verifySessionToken(
  token: string,
  expectedType: 'access' | 'refresh',
  rawSecret?: string,
): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  try {
    const expectedSig = crypto
      .createHmac('sha256', deriveSigningSecret(rawSecret))
      .update(`${header}.${body}`)
      .digest();
    const actualSig = base64UrlDecode(sig);
    if (expectedSig.length !== actualSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

    const decoded = JSON.parse(base64UrlDecode(body).toString('utf8')) as SessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.sub || !decoded.email || decoded.typ !== expectedType) return null;
    if (typeof decoded.exp !== 'number' || decoded.exp <= now) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}
