import ExcelJS from 'exceljs';
import { WS_FKTP_ENDPOINTS } from '@/types/queue';

export interface ExportExcelOptions {
  customBaseUrl?: string;
  namaFaskes?: string;
  kdFaskes?: string;
  picName?: string;
  picPhone?: string;
  kantorCabang?: string;
  devUser?: string;
  environment?: 'tester' | 'production';
}

function sanitizeSpreadsheetCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

export async function exportWsFktpExcel(options?: ExportExcelOptions): Promise<boolean> {
  try {
    const defaultOrigin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://kliniksombanmedika.id';
    const rawBaseUrl = (options?.customBaseUrl || defaultOrigin).trim().replace(/\/+$/, '');
    let customBaseUrl = defaultOrigin;
    try {
      const parsed = new URL(rawBaseUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        customBaseUrl = parsed.origin;
      }
    } catch {
      customBaseUrl = defaultOrigin;
    }

    const namaFaskes = sanitizeSpreadsheetCell(options?.namaFaskes || '-');
    const kdFaskes = sanitizeSpreadsheetCell(options?.kdFaskes || '-');
    const picName = sanitizeSpreadsheetCell(options?.picName || '-');
    const picPhone = sanitizeSpreadsheetCell(options?.picPhone || '-');
    const kantorCabang = sanitizeSpreadsheetCell(options?.kantorCabang || '-');
    const devUser = sanitizeSpreadsheetCell(options?.devUser || '-');
    const isProd = options?.environment === 'production';
    const envLabel = isProd ? 'Production' : 'Development';

    const wb = new ExcelJS.Workbook();
    wb.creator = namaFaskes;

    // Sheet 1: Template Format BPJS Kesehatan
    const ws1 = wb.addWorksheet('Formulir WS FKTP BPJS');
    ws1.addRow([
      `URL WS FKTP ${isProd ? 'Production' : 'Development / Tester'} Bridging Antrean Online Versi 2`,
    ]);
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
      `URL WS FKTP ${envLabel}`,
      `User ${envLabel}`,
      `Password ${envLabel}`,
    ]);

    WS_FKTP_ENDPOINTS.forEach((item, idx) => {
      ws1.addRow([
        idx === 0 ? 1 : '',
        idx === 0 ? kdFaskes : '',
        idx === 0 ? namaFaskes : '',
        idx === 0 ? picName : '',
        idx === 0 ? picPhone : '',
        idx === 0 ? namaFaskes : '',
        idx === 0 ? '-' : '',
        idx === 0 ? kantorCabang : '',
        item.jenisMethod,
        customBaseUrl.replace(/\/$/, '') + item.path,
        idx === 0 ? devUser : '',
        idx === 0 ? '******' : '',
      ]);
    });

    ws1.mergeCells('A1:L1');
    const colWidths1 = [6, 14, 26, 25, 16, 26, 15, 18, 22, 60, 18, 22];
    colWidths1.forEach((w, i) => {
      ws1.getColumn(i + 1).width = w;
    });

    // Sheet 2: Rincian Teknis Endpoint
    const ws2 = wb.addWorksheet('Rincian Teknis Endpoint');
    ws2.addRow(['DOKUMENTASI RINCIAN TEKNIS ENDPOINT WS FKTP BPJS KESEHATAN (ANTREAN ONLINE V2)']);
    ws2.addRow([`Faskes: ${namaFaskes} | Kode: ${kdFaskes} | Status: Terhubung Aktif`]);
    ws2.addRow([]);
    ws2.addRow([
      'No',
      'Jenis Method BPJS',
      'HTTP Method',
      'Endpoint URL Production',
      'Keterangan Fungsi',
    ]);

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

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'URL_WS_FKTP_Production_Bridging_Antrean_Online_V2.xlsx';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return true;
  } catch (err) {
    console.error('Failed to export Excel client-side:', err);
    return false;
  }
}
