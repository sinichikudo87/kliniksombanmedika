import { NextRequest, NextResponse } from 'next/server';
import { getMySqlPool } from '@/lib/mysql-db';
import { requireWsFktpOrStaff, sanitizeErrorForClient } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  try {
    const auth = await requireWsFktpOrStaff(req);
    if (!auth.ok) return auth.response;

    const body = await req.json().catch(() => ({}));
    const { kodebooking } = body;

    if (!kodebooking || typeof kodebooking !== 'string') {
      return NextResponse.json(
        { metadata: { code: 400, message: 'Parameter kodebooking wajib diisi' } },
        { status: 400 }
      );
    }

    const pool = getMySqlPool();
    const [result]: [any, any] = await pool.query(
      'UPDATE queues SET status = "BATAL" WHERE kode_booking = ? OR nomor_antrean = ?',
      [kodebooking.trim(), kodebooking.trim()]
    );

    if (result.affectedRows === 0) {
      return NextResponse.json(
        { metadata: { code: 404, message: 'Antrean dengan kode tersebut tidak ditemukan' } },
        { status: 404 }
      );
    }

    return NextResponse.json({
      metadata: {
        code: 200,
        message: 'Antrean Versi 2 Berhasil Dibatalkan',
      },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { metadata: { code: 500, message: sanitizeErrorForClient(err, 'Terjadi kesalahan server') } },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}
