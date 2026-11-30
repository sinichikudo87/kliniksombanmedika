import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb } from '@/lib/mysql-db';
import {
  checkRateLimit,
  getClientIp,
  sanitizeErrorForClient,
  signWsFktpToken,
} from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  const clientIp = getClientIp(req);
  if (!checkRateLimit(`ws-auth:${clientIp}`, 30, 5 * 60 * 1000)) {
    return NextResponse.json(
      { metadata: { code: 429, message: 'Terlalu banyak permintaan otentikasi' } },
      { status: 429 }
    );
  }

  const username = req.headers.get('x-username')?.trim();
  const password = req.headers.get('x-password');

  if (!username || !password) {
    return NextResponse.json(
      {
        metadata: {
          code: 401,
          message: 'Header x-username dan x-password wajib disertakan',
        },
      },
      { status: 401 }
    );
  }

  try {
    const authResult = await mySqlDb.authenticateUser(username, password);

    if (!authResult.success || !authResult.user) {
      return NextResponse.json(
        {
          metadata: {
            code: 401,
            message: authResult.message || 'Username atau Password Web Service Salah',
          },
        },
        { status: 401 }
      );
    }

    const token = signWsFktpToken(authResult.user.username, authResult.user.role);

    return NextResponse.json({
      response: {
        token,
      },
      metadata: {
        code: 200,
        message: 'OK',
      },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        metadata: {
          code: 500,
          message: sanitizeErrorForClient(err, 'Gagal verifikasi kredensial akun'),
        },
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
