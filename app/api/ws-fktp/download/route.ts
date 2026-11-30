import { NextRequest, NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { WS_FKTP_ENDPOINTS } from '@/types/queue';
import { getMySqlPool } from '@/lib/mysql-db';
import { requireStaffSession, sanitizeCsvCell, sanitizeErrorForClient } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = await requireStaffSession(req);
    if (!auth.ok) {
      return auth.response;
    }

    const searchParams = req.nextUrl.searchParams;
    const rawEnvUrl = (process.env.APP_URL || '').trim();
    const envAppUrl = /^https?:\/\//i.test(rawEnvUrl) ? rawEnvUrl.replace(/\/+$/, '') : '';
    const defaultAppUrl = envAppUrl || req.nextUrl.origin || 'https://kliniksombanmedika.id';
    const rawParamUrl = (searchParams.get('baseUrl') || '').trim();
    let customBaseUrl = defaultAppUrl;
    if (rawParamUrl) {
      try {
        const parsed = new URL(rawParamUrl);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          customBaseUrl = parsed.origin;
        }
      } catch {
        customBaseUrl = defaultAppUrl;
      }
    }

    let kdFaskes = '019U901';
    let namaFaskes = 'KLINIK SOMBAN MEDIKA';
    let devUser = '';

    try {
      const pool = getMySqlPool();
      const [rows]: [any, any] = await pool.query('SELECT kd_faskes, nama_faskes, dev_user FROM faskes_config LIMIT 1');
      if (rows && rows.length > 0) {
        kdFaskes = rows[0].kd_faskes || kdFaskes;
        namaFaskes = rows[0].nama_faskes || namaFaskes;
        devUser = rows[0].dev_user || '';
      }
    } catch {
      // Fallback to defaults if MySQL is offline
    }

    const picName = sanitizeCsvCell((searchParams.get('pic') || '-').slice(0, 80));
    const picPhone = sanitizeCsvCell((searchParams.get('phone') || '-').slice(0, 30));
    const kantorCabang = sanitizeCsvCell((searchParams.get('kc') || '-').slice(0, 80));

    const wb = new ExcelJS.Workbook();
    wb.creator = namaFaskes;

    const ws1 = wb.addWorksheet('Formulir WS FKTP BPJS');
    ws1.addRow(['URL WS FKTP Production Bridging Antrean Online Versi 2']);
    ws1.addRow([]);
    ws1.addRow([
      'No',
      'Kode FKTP',
      'Nama FKTP',
      'Nama PIC FKTP',
      'No HP PIC',
      'Nama Vendor / Pengembang Sistem Informasi',
      'Kepwil',
      'Kantor Cabang',
      'Jenis Method',
      'URL WS FKTP Production',
      'User Production',
      'Password Production',
    ]);

    WS_FKTP_ENDPOINTS.forEach((item, idx) => {
      ws1.addRow([
        idx === 0 ? 1 : '',
        idx === 0 ? sanitizeCsvCell(kdFaskes) : '',
        idx === 0 ? sanitizeCsvCell(namaFaskes) : '',
        idx === 0 ? picName : '',
        idx === 0 ? picPhone : '',
        idx === 0 ? sanitizeCsvCell(namaFaskes) : '',
        idx === 0 ? '-' : '',
        idx === 0 ? kantorCabang : '',
        item.jenisMethod,
        customBaseUrl.replace(/\/$/, '') + item.path,
        idx === 0 ? sanitizeCsvCell(devUser) : '',
        idx === 0 ? '******' : '',
      ]);
    });

    ws1.mergeCells('A1:L1');
    const colWidths1 = [6, 14, 26, 25, 16, 26, 15, 18, 22, 60, 18, 22];
    colWidths1.forEach((w, i) => {
      ws1.getColumn(i + 1).width = w;
    });

    const ws2 = wb.addWorksheet('Rincian Teknis Endpoint');
    ws2.addRow(['DOKUMENTASI RINCIAN TEKNIS ENDPOINT WS FKTP BPJS KESEHATAN (ANTREAN ONLINE V2)']);
    ws2.addRow([`Faskes: ${sanitizeCsvCell(namaFaskes)} | Kode: ${sanitizeCsvCell(kdFaskes)} | Status: Terhubung Aktif`]);
    ws2.addRow([]);
    ws2.addRow(['No', 'Jenis Method BPJS', 'HTTP Method', 'Endpoint URL Production', 'Keterangan Fungsi']);
    WS_FKTP_ENDPOINTS.forEach((item) => {
      ws2.addRow([
        item.no,
        item.jenisMethod,
        item.httpMethod,
        customBaseUrl.replace(/\/$/, '') + item.path,
        item.description,
      ]);
    });

    ws2.mergeCells('A1:E1');
    ws2.mergeCells('A2:E2');
    [6, 22, 14, 55, 60].forEach((w, i) => {
      ws2.getColumn(i + 1).width = w;
    });

    const buf = await wb.xlsx.writeBuffer();

    return new NextResponse(Buffer.from(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="URL_WS_FKTP_Production_Bridging_Antrean_Online_V2.xlsx"',
      },
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { error: sanitizeErrorForClient(error, 'Gagal menyiapkan dokumen Excel') },
      { status: 500 }
    );
  }
}
