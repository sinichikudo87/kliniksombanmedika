import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb } from '@/lib/mysql-db';
import { requireStaffSession, sanitizeErrorForClient } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffSession(req);
    if (!auth.ok) {
      return auth.response;
    }

    const result = await mySqlDb.getPcareVisits();
    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          source: result.source,
          visits: [],
          message: 'Gagal memuat riwayat kunjungan PCare',
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      source: result.source,
      visits: result.visits,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        visits: [],
        message: sanitizeErrorForClient(error, 'Gagal memuat riwayat kunjungan PCare'),
      },
      { status: 500 }
    );
  }
}
