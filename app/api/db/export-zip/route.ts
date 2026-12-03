import { NextRequest, NextResponse } from 'next/server';
import { buildCompleteDatabaseZip } from '@/lib/db-export-bundle';
import {
  ADMIN_ROLES,
  requireStaffSession,
  sanitizeErrorForClient,
  verifySameOriginCsrf,
} from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOriginCsrf(req)) {
      return NextResponse.json(
        { success: false, message: 'Permintaan lintas origin ditolak.' },
        { status: 403 }
      );
    }

    const auth = await requireStaffSession(req, ADMIN_ROLES);
    if (!auth.ok) return auth.response;

    const { buffer } = await buildCompleteDatabaseZip({ includeLiveTables: true });
    const filename = `database_lengkap_klinik_somban_medika_${new Date().toISOString().slice(0, 10)}.zip`;

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: sanitizeErrorForClient(error, 'Gagal membuat arsip database ZIP') },
      { status: 500 }
    );
  }
}
