import fs from 'fs';
import path from 'path';
import { INDONESIA_REFERRAL_HOSPITALS } from './indonesia-hospitals';
import { mySqlDb, testMySqlConnection } from './mysql-db';
import { buildZipBuffer, ZipEntryInput } from './zip-builder';

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return 'NULL';
  const escaped = String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
  return `'${escaped}'`;
}

export function buildMasterRsRujukanSql(): string {
  const header = [
    '-- ==============================================================================',
    `-- DATA MASTER RS RUJUKAN BPJS KESEHATAN (38 PROVINSI - ${INDONESIA_REFERRAL_HOSPITALS.length} RUMAH SAKIT)`,
    '-- Database: klinik_somban_medika_xx26',
    '-- ==============================================================================',
    '',
    'USE `klinik_somban_medika_xx26`;',
    '',
  ].join('\n');

  const rowsSql = INDONESIA_REFERRAL_HOSPITALS.map((rs) => {
    const id = `rs-${rs.kodeFaskes.toLowerCase()}`;
    return `INSERT IGNORE INTO \`rs_rujukan\` (\`id\`, \`kode_faskes\`, \`nama\`, \`kelas\`, \`jenis\`, \`kota\`, \`provinsi\`, \`alamat\`, \`telepon\`, \`is_bpjs\`) VALUES (${sqlStr(id)}, ${sqlStr(rs.kodeFaskes)}, ${sqlStr(rs.nama)}, ${sqlStr(rs.kelas)}, ${sqlStr(rs.jenis)}, ${sqlStr(rs.kota)}, ${sqlStr(rs.provinsi)}, ${sqlStr(rs.alamat || null)}, ${sqlStr(rs.telepon || null)}, ${rs.isBpjs === false ? 0 : 1});`;
  });

  return header + rowsSql.join('\n') + '\n';
}

export async function buildCompleteDatabaseZip(options?: {
  includeLiveTables?: boolean;
}): Promise<{ buffer: Buffer; fileCount: number; liveConnected: boolean }> {
  const dataDir = path.join(process.cwd(), 'data');
  const schemaPath = path.join(dataDir, 'schema.sql');
  const proceduresPath = path.join(dataDir, 'procedures.sql');

  const schemaSql = fs.existsSync(schemaPath)
    ? fs.readFileSync(schemaPath, 'utf8')
    : '-- schema.sql tidak ditemukan';
  const proceduresSql = fs.existsSync(proceduresPath)
    ? fs.readFileSync(proceduresPath, 'utf8')
    : '-- procedures.sql tidak ditemukan';
  const masterRsSql = buildMasterRsRujukanSql();

  const fullSchemaAndMasterSql = [
    schemaSql.trim(),
    '',
    '-- ==============================================================================',
    '-- LANJUTAN: DATA MASTER RS RUJUKAN SELURUH INDONESIA (38 PROVINSI)',
    '-- ==============================================================================',
    masterRsSql.replace(/^USE `klinik_somban_medika_xx26`;\s*/m, ''),
  ].join('\n');

  const readmeTxt = [
    '==============================================================================',
    'PAKET DATABASE LENGKAP - KLINIK SOMBAN MEDIKA (KODE FASKES: 019U901)',
    'Database MySQL: klinik_somban_medika_xx26',
    '==============================================================================',
    '',
    'DAFTAR FILE DI DALAM ZIP:',
    '1. 00_FULL_SCHEMA_AND_MASTER_IMPORT.sql',
    '   -> Gabungan seluruh tabel (users, faskes_config, poliklinik, patients,',
    '      queues, security_logs, bridging_logs, rs_rujukan, pcare_visits)',
    `      beserta ${INDONESIA_REFERRAL_HOSPITALS.length} master RS Rujukan di 38 provinsi Indonesia.`,
    '   -> Dapat langsung di-import lewat phpMyAdmin, DBeaver, atau MySQL CLI.',
    '',
    '2. 01_schema.sql',
    '   -> Struktur seluruh 8 tabel + seed awal pengguna, poli, dan RS prioritas.',
    '',
    '3. 02_procedures.sql',
    '   -> 6 Stored Procedures MySQL (otentikasi, buat antrean, panggil, dokter, selesai, audit).',
    '   -> Jalankan lewat MySQL CLI karena menggunakan sintaks DELIMITER $$.',
    '',
    '4. 03_master_rs_rujukan_38_provinsi.sql',
    `   -> Seed lengkap ${INDONESIA_REFERRAL_HOSPITALS.length} RS Rujukan BPJS se-Indonesia.`,
    '',
    '5. 04_live_*.sql (jika diekspor saat server MySQL terhubung)',
    '   -> Dump baris data operasional live dari server MySQL.',
    '',
    'CARA IMPORT CEPAT DI VPS LINUX (MySQL / MariaDB):',
    '  mysql -u root -p < 00_FULL_SCHEMA_AND_MASTER_IMPORT.sql',
    '  mysql -u root -p klinik_somban_medika_xx26 < 02_procedures.sql',
    '',
    'CATATAN KEAMANAN:',
    '  - Secret Key & User Key BPJS Production (PCare & Antrol) dikonfigurasi via .env',
    '    atau menu Pengaturan Bridging setelah login agar kredensial tetap aman.',
    `  - Dibuat pada: ${new Date().toISOString()}`,
    '',
  ].join('\n');

  const entries: ZipEntryInput[] = [
    { name: '00_FULL_SCHEMA_AND_MASTER_IMPORT.sql', content: fullSchemaAndMasterSql },
    { name: '01_schema.sql', content: schemaSql },
    { name: '02_procedures.sql', content: proceduresSql },
    { name: '03_master_rs_rujukan_38_provinsi.sql', content: masterRsSql },
    { name: 'README_IMPORT_MYSQL.txt', content: readmeTxt },
  ];

  let liveConnected = false;
  if (options?.includeLiveTables) {
    const connTest = await testMySqlConnection().catch(() => ({ success: false }));
    if (connTest.success) {
      liveConnected = true;
      const liveTables = [
        { table: 'poliklinik', file: '04_live_poliklinik.sql' },
        { table: 'patients', file: '05_live_patients.sql' },
        { table: 'queues', file: '06_live_queues.sql' },
        { table: 'pcare_visits', file: '07_live_pcare_visits.sql' },
        { table: 'security_logs', file: '08_live_security_logs.sql' },
        { table: 'bridging_logs', file: '09_live_bridging_logs.sql' },
        { table: 'rs_rujukan', file: '10_live_rs_rujukan.sql' },
      ];
      for (const item of liveTables) {
        try {
          const dumpSql = await mySqlDb.exportTableSql(item.table);
          entries.push({ name: item.file, content: dumpSql });
        } catch {
          // Skip table if unreachable
        }
      }
    }
  }

  return {
    buffer: buildZipBuffer(entries),
    fileCount: entries.length,
    liveConnected,
  };
}
