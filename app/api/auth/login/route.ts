import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb } from '@/lib/mysql-db';
import {
  checkRateLimit,
  getClientIp,
  getSessionCookieOptions,
  LEGACY_COOKIE_NAME,
  sanitizeErrorForClient,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifySameOriginCsrf,
} from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOriginCsrf(req)) {
      return NextResponse.json(
        { success: false, message: 'Permintaan lintas origin ditolak.' },
        { status: 403 }
      );
    }

    const clientIp = getClientIp(req);
    if (!checkRateLimit(`login:${clientIp}`, 20, 5 * 60 * 1000)) {
      return NextResponse.json(
        { success: false, message: 'Terlalu banyak percobaan login. Silakan tunggu beberapa menit.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || !password || username.length > 80 || password.length > 128) {
      return NextResponse.json(
        { success: false, message: 'Username dan password wajib diisi dengan format yang valid' },
        { status: 400 }
      );
    }

    const authResult = await mySqlDb.authenticateUser(username, password);

    if (!authResult.success || !authResult.user) {
      return NextResponse.json(
        {
          success: false,
          message: authResult.message,
          source: authResult.source,
          ...(authResult.errorCode ? { errorCode: authResult.errorCode } : {}),
        },
        { status: authResult.statusCode || 401 }
      );
    }

    const sessionToken = signSessionToken({
      id: authResult.user.id,
      username: authResult.user.username,
      role: authResult.user.role,
    });

    const response = NextResponse.json({
      success: true,
      message: authResult.message,
      user: authResult.user,
      source: authResult.source,
      loginTime: new Date().toISOString(),
    });

    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, getSessionCookieOptions(req, 60 * 60 * 24 * 7));
    response.cookies.delete(LEGACY_COOKIE_NAME);

    return response;
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: sanitizeErrorForClient(error, 'Terjadi kesalahan sistem autentikasi') },
      { status: 500 }
    );
  }
}
