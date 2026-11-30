import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb } from '@/lib/mysql-db';
import { requireStaffSession, sanitizeErrorForClient } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffSession(req);
    if (!auth.ok) {
      return auth.response;
    }

    const body = await req.json().catch(() => ({}));
    const requestedUsername = typeof body.username === 'string' ? body.username.trim() : '';
    const oldPassword = typeof body.oldPassword === 'string' ? body.oldPassword.trim() : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword.trim() : '';

    if (requestedUsername && requestedUsername.toLowerCase() !== auth.user.username.toLowerCase()) {
      return NextResponse.json(
        { success: false, message: 'Anda tidak memiliki izin mengubah password akun lain.' },
        { status: 403 }
      );
    }

    if (!oldPassword || !newPassword) {
      return NextResponse.json(
        { success: false, message: 'Password lama dan password baru wajib diisi' },
        { status: 400 }
      );
    }

    if (newPassword.length < 6 || newPassword.length > 128) {
      return NextResponse.json(
        { success: false, message: 'Password baru harus 6 hingga 128 karakter' },
        { status: 400 }
      );
    }

    if (newPassword === '000000') {
      return NextResponse.json(
        { success: false, message: 'Password baru tidak boleh menggunakan password default (000000)' },
        { status: 400 }
      );
    }

    const result = await mySqlDb.changePassword(
      auth.user.username,
      oldPassword,
      newPassword
    );

    if (!result.success) {
      return NextResponse.json(
        { success: false, message: result.message },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: result.message,
      user: result.user,
      updatedAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: sanitizeErrorForClient(error, 'Gagal mengubah password') },
      { status: 500 }
    );
  }
}
