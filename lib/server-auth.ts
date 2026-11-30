import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb } from '@/lib/mysql-db';

export const SESSION_COOKIE_NAME = 'tpmd_session';
export const LEGACY_COOKIE_NAME = 'tpmd_session_username';

const ALLOWED_BPJS_HOSTS = new Set([
  'apijkn.bpjs-kesehatan.go.id',
  'apijkn-dev.bpjs-kesehatan.go.id',
]);

export const STAFF_ROLES = [
  'ADMIN',
  'ADMIN_RME',
  'ADMIN_BRIDGING',
  'DOKTER',
  'PETUGAS_LOKET',
  'PETUGAS_PENDAFTARAN',
  'PETUGAS_FARMASI',
] as const;

export const ADMIN_ROLES = ['ADMIN', 'ADMIN_RME'] as const;
export const CONFIG_ADMIN_ROLES = ['ADMIN', 'ADMIN_RME', 'ADMIN_BRIDGING'] as const;

export interface AuthenticatedSessionUser {
  id: string;
  username: string;
  namaLengkap: string;
  role: string;
  nip: string;
  kdFaskes: string;
  isActive: boolean;
  mustChangePassword: boolean;
}

const globalForAuth = globalThis as typeof globalThis & {
  __tpmdSessionSecret?: string;
  __tpmdRateLimitStore?: Map<string, { count: number; resetAt: number }>;
};

function getSessionSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 32) {
    return envSecret;
  }
  if (!globalForAuth.__tpmdSessionSecret) {
    globalForAuth.__tpmdSessionSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalForAuth.__tpmdSessionSecret;
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(user: { id: string; username: string; role: string }, ttlSeconds = 60 * 60 * 24 * 7): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    username: user.username,
    role: user.role,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest();
  return `${payloadB64}.${toBase64Url(sig)}`;
}

export function verifySessionToken(token?: string | null): { sub: string; username: string; role: string; exp: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest()
  );
  if (!timingSafeStringEqual(sigB64, expectedSig)) {
    return null;
  }

  try {
    const decoded = JSON.parse(fromBase64Url(payloadB64).toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded?.username || typeof decoded.exp !== 'number' || decoded.exp <= nowSec) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function signWsFktpToken(username: string, role: string, ttlSeconds = 3600): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = toBase64Url(
    JSON.stringify({
      sub: username,
      role,
      scope: 'ws-fktp',
      iat: nowSec,
      exp: nowSec + ttlSeconds,
    })
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(signingInput).digest();
  return `${signingInput}.${toBase64Url(sig)}`;
}

export function verifyWsFktpToken(token?: string | null): { sub: string; role: string } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = toBase64Url(
    crypto.createHmac('sha256', getSessionSecret()).update(signingInput).digest()
  );
  if (!timingSafeStringEqual(sigB64, expectedSig)) {
    return null;
  }

  try {
    const payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8'));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload?.sub || payload.scope !== 'ws-fktp' || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
      return null;
    }
    return { sub: payload.sub, role: payload.role };
  } catch {
    return null;
  }
}

export function getSessionCookieOptions(req: NextRequest, maxAgeSeconds: number) {
  const forwardedProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  const isHttps = forwardedProto === 'https' || req.nextUrl.protocol === 'https:';
  if (isHttps) {
    return {
      httpOnly: true,
      secure: true,
      sameSite: 'none' as const,
      partitioned: true,
      path: '/',
      maxAge: maxAgeSeconds,
    };
  }
  return {
    httpOnly: true,
    secure: false,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || 'local';
}

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  if (!globalForAuth.__tpmdRateLimitStore) {
    globalForAuth.__tpmdRateLimitStore = new Map();
  }
  const store = globalForAuth.__tpmdRateLimitStore;
  const now = Date.now();

  if (store.size > 2000) {
    for (const [k, entry] of store.entries()) {
      if (entry.resetAt <= now) {
        store.delete(k);
      }
    }
  }

  const existing = store.get(key);
  if (!existing || existing.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (existing.count >= maxRequests) {
    return false;
  }

  existing.count += 1;
  return true;
}

export function verifySameOriginCsrf(req: NextRequest): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const expectedHost = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    req.nextUrl.host ||
    ''
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }

  const referer = req.headers.get('referer');
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      return Boolean(expectedHost && refererHost === expectedHost);
    } catch {
      return false;
    }
  }

  return true;
}

export async function getAuthenticatedUser(req?: NextRequest): Promise<AuthenticatedSessionUser | null> {
  try {
    let rawToken: string | undefined;
    if (req) {
      rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    } else {
      const cookieStore = await cookies();
      rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    }

    const parsed = verifySessionToken(rawToken);
    if (!parsed) {
      return null;
    }

    const dbUser = await mySqlDb.getUserByUsernameSafe(parsed.username);
    if (!dbUser || !dbUser.isActive) {
      return null;
    }

    return dbUser;
  } catch {
    return null;
  }
}

export async function requireStaffSession(
  req: NextRequest,
  allowedRoles?: readonly string[]
): Promise<{ ok: true; user: AuthenticatedSessionUser } | { ok: false; response: NextResponse }> {
  if (!verifySameOriginCsrf(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Permintaan lintas origin ditolak oleh kebijakan keamanan.' },
        { status: 403 }
      ),
    };
  }

  const user = await getAuthenticatedUser(req);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Otentikasi petugas diperlukan. Silakan login terlebih dahulu.' },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Akses ditolak: peran akun Anda tidak memiliki izin untuk operasi ini.' },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user };
}

export async function requireWsFktpOrStaff(
  req: NextRequest
): Promise<{ ok: true; actor: string; via: 'WS_TOKEN' | 'STAFF_SESSION' } | { ok: false; response: NextResponse }> {
  const xToken = req.headers.get('x-token');
  if (xToken) {
    const tokenData = verifyWsFktpToken(xToken);
    if (!tokenData) {
      return {
        ok: false,
        response: NextResponse.json(
          { metadata: { code: 401, message: 'Token x-token tidak valid atau kedaluwarsa' } },
          { status: 401 }
        ),
      };
    }
    return { ok: true, actor: tokenData.sub, via: 'WS_TOKEN' };
  }

  if (!verifySameOriginCsrf(req)) {
    return {
      ok: false,
      response: NextResponse.json(
        { metadata: { code: 403, message: 'Permintaan ditolak oleh kebijakan keamanan origin' } },
        { status: 403 }
      ),
    };
  }

  const staffUser = await getAuthenticatedUser(req);
  if (!staffUser) {
    return {
      ok: false,
      response: NextResponse.json(
        { metadata: { code: 401, message: 'Otorisasi x-token atau sesi petugas diperlukan' } },
        { status: 401 }
      ),
    };
  }

  return { ok: true, actor: staffUser.username, via: 'STAFF_SESSION' };
}

export class BpjsUrlValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BpjsUrlValidationError';
  }
}

export function validateBpjsOutboundUrl(
  rawUrl: unknown,
  fallbackUrl: string
): string {
  const candidate = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : fallbackUrl;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new BpjsUrlValidationError('Format Base URL BPJS tidak valid.');
  }

  if (parsed.protocol !== 'https:') {
    throw new BpjsUrlValidationError('Base URL BPJS wajib menggunakan protokol HTTPS.');
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw new BpjsUrlValidationError('Base URL BPJS tidak diizinkan mengandung kredensial atau port kustom.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_BPJS_HOSTS.has(host)) {
    throw new BpjsUrlValidationError('Host tujuan tidak termasuk dalam daftar resmi layanan BPJS Kesehatan.');
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return text;
}

export function sanitizeErrorForClient(err: unknown, fallbackMessage: string): string {
  if (err) {
    console.error('[Server Error]', err);
  }
  return fallbackMessage;
}
