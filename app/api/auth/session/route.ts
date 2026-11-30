import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  LEGACY_COOKIE_NAME,
  sanitizeErrorForClient,
  SESSION_COOKIE_NAME,
} from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);

    if (!user) {
      const res = NextResponse.json({ authenticated: false, user: null });
      if (req.cookies.get(SESSION_COOKIE_NAME)) {
        res.cookies.delete(SESSION_COOKIE_NAME);
      }
      if (req.cookies.get(LEGACY_COOKIE_NAME)) {
        res.cookies.delete(LEGACY_COOKIE_NAME);
      }
      return res;
    }

    return NextResponse.json({
      authenticated: true,
      user,
      source: 'MYSQL',
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { authenticated: false, error: sanitizeErrorForClient(error, 'Gagal memeriksa sesi') },
      { status: 500 }
    );
  }
}
