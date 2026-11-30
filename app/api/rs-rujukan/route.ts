import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb } from '@/lib/mysql-db';
import { INDONESIA_PROVINCES, ReferralHospital } from '@/lib/indonesia-hospitals';
import { CONFIG_ADMIN_ROLES, requireStaffSession, sanitizeErrorForClient } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get('q') || '').slice(0, 100);
    const provinsi = (req.nextUrl.searchParams.get('provinsi') || 'ALL').slice(0, 80);

    const result = await mySqlDb.getReferralHospitals(q, provinsi);

    return NextResponse.json({
      success: !result.error,
      source: result.source,
      total: result.hospitals.length,
      hospitals: result.hospitals,
      provinces: INDONESIA_PROVINCES,
      ...(result.error ? { message: 'Gagal memuat sebagian data RS rujukan' } : {}),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: sanitizeErrorForClient(error, 'Gagal memuat daftar RS Rujukan') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireStaffSession(req, [...CONFIG_ADMIN_ROLES, 'DOKTER']);
    if (!auth.ok) {
      return auth.response;
    }

    const body = await req.json().catch(() => ({}));

    if (body.action === 'seed') {
      const seedRes = await mySqlDb.seedAllReferralHospitals();
      return NextResponse.json(seedRes, { status: seedRes.success ? 200 : 500 });
    }

    const { kodeFaskes, nama, kelas, jenis, kota, provinsi, alamat, telepon, isBpjs } = body;

    if (!kodeFaskes || !nama || !kota || !provinsi) {
      return NextResponse.json(
        {
          success: false,
          message: 'Kode Faskes, Nama Rumah Sakit, Kota/Kabupaten, dan Provinsi wajib diisi.',
        },
        { status: 400 }
      );
    }

    const validKelas: ReferralHospital['kelas'][] = ['A', 'B', 'C', 'D', 'Khusus'];
    const resolvedKelas = validKelas.includes(kelas) ? kelas : 'B';

    const result = await mySqlDb.addReferralHospital({
      kodeFaskes: String(kodeFaskes).trim().slice(0, 20),
      nama: String(nama).trim().slice(0, 200),
      kelas: resolvedKelas,
      jenis: String(jenis || 'RSUD').trim().slice(0, 80),
      kota: String(kota).trim().slice(0, 120),
      provinsi: String(provinsi).trim().slice(0, 120),
      alamat: String(alamat || '').trim().slice(0, 500),
      telepon: String(telepon || '').trim().slice(0, 50),
      isBpjs: isBpjs !== false,
    });

    if (!result.success) {
      return NextResponse.json(
        { success: false, message: 'Gagal menyimpan data RS Rujukan' },
        { status: 500 }
      );
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, message: sanitizeErrorForClient(error, 'Gagal menyimpan RS Rujukan') },
      { status: 500 }
    );
  }
}
