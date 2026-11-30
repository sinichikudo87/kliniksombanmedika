import { NextRequest, NextResponse } from 'next/server';
import {
  LEGACY_COOKIE_NAME,
  sanitizeErrorForClient,
  SESSION_COOKIE_NAME,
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

    const res = NextResponse.json({ success: true, message: 'Logout berhasil' });
    res.cookies.delete(SESSION_COOKIE_NAME);
    res.cookies.delete(LEGACY_COOKIE_NAME);
    return res;
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: sanitizeErrorForClient(error, 'Gagal logout') },
      { status: 500 }
    );
  }
}
