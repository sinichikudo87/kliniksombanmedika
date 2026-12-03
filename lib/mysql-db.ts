import mysql from 'mysql2/promise';
import crypto from 'crypto';
import { QueueItem, Patient, BpjsBridgingConfig, AuditSecurityLog, BridgingLog, PoliInfo } from '@/types/queue';
import { INDONESIA_REFERRAL_HOSPITALS, ReferralHospital } from '@/lib/indonesia-hospitals';
import fs from 'fs';
import path from 'path';
import { getEnvBpjsDefaults, readServerBpjsCredentialsStore } from '@/lib/bpjs-server-config';

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash?: string | null): boolean {
  if (!plainPassword || !storedHash) return false;
  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, hexHash] = parts;
    if (!salt || !hexHash) return false;
    try {
      const derived = crypto.scryptSync(plainPassword, salt, 64);
      const expected = Buffer.from(hexHash, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    } catch {
      return false;
    }
  }

  // Support legacy SHA-256 hex hashes (e.g. stored procedures) and plaintext with constant-time comparison
  if (/^[a-f0-9]{64}$/i.test(storedHash)) {
    const shaHex = crypto.createHash('sha256').update(plainPassword).digest('hex');
    const bufA = Buffer.from(shaHex.toLowerCase(), 'utf8');
    const bufB = Buffer.from(storedHash.toLowerCase(), 'utf8');
    return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
  }

  // Legacy plaintext compatibility with constant-time hash comparison (auto-migrated on login)
  const digestA = crypto.createHash('sha256').update(plainPassword).digest();
  const digestB = crypto.createHash('sha256').update(storedHash).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export interface MySqlConfig {
  host: string;
  port: number;
  user: string;
  password?: string;
  database: string;
  ssl?: boolean;
}

export interface PcareVisitRecord {
  id: string;
  noKunjungan: string | null;
  noRujukan?: string | null;
  queueId?: string | null;
  noKartu: string;
  nik?: string | null;
  namaPasien: string;
  poliKode: string;
  poliNama: string;
  sistole?: number;
  diastole?: number;
  heartRate?: number;
  respRate?: number;
  suhu?: string;
  beratBadan?: number | null;
  tinggiBadan?: number | null;
  kesadaran?: string;
  anamnesa?: string | null;
  diagnosaKode: string;
  diagnosaNama: string;
  terapiObat?: string | null;
  statusPulang: string;
  ppkRujuk?: string | null;
  namaPpkRujuk?: string | null;
  poliRujuk?: string | null;
  tglRencanaRujuk?: string | null;
  catatanRujukan?: string | null;
  isBridged: boolean;
  bridgingStatus: string;
  bpjsResponse?: any;
  createdAt?: string;
}

// Production VPS configuration - credentials strictly read from server environment variables
export const getDefaultMySqlConfig = (): MySqlConfig => {
  let parsedUrl: URL | null = null;
  const rawDatabaseUrl = (process.env.DATABASE_URL || '').trim();
  if (rawDatabaseUrl) {
    try {
      parsedUrl = new URL(rawDatabaseUrl);
    } catch {
      parsedUrl = null;
    }
  }

  const host = (process.env.MYSQL_HOST || parsedUrl?.hostname || 'localhost').trim();
  const portRaw = process.env.MYSQL_PORT || parsedUrl?.port || '';
  const port = portRaw ? parseInt(portRaw, 10) : 3306;
  const user = (process.env.MYSQL_USER || (parsedUrl ? decodeURIComponent(parsedUrl.username || '') : '')).trim();
  const password = process.env.MYSQL_PASSWORD ?? (parsedUrl ? decodeURIComponent(parsedUrl.password || '') : '');
  const dbFromUrl = parsedUrl?.pathname ? parsedUrl.pathname.replace(/^\/+/, '') : '';
  const database = (process.env.MYSQL_DATABASE || dbFromUrl || 'klinik_somban_medika_xx26').trim();
  const ssl = process.env.MYSQL_SSL === 'true';

  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 3306,
    user,
    password,
    database,
    ssl,
  };
};

let activePool: mysql.Pool | null = null;
let hasCustomPoolConfig = false;
let masterHospitalsSyncedInProcess = false;
let securityLogsSchemaVerifiedInProcess = false;
let currentConfig: MySqlConfig = getDefaultMySqlConfig();
let lastConnectionStatus: {
  connected: boolean;
  version?: string;
  error?: string;
  testedAt?: string;
  latencyMs?: number;
} = {
  connected: false,
  error: 'Belum dilakukan uji koneksi server',
};

function mapPoliRow(r: any): PoliInfo {
  return {
    kode: r.kode,
    nama: r.nama,
    prefix: r.prefix,
    dokter: r.dokter_nama || '',
    sip: r.sip || '',
    ruang: r.ruang || '',
    durasiRataRataMenit: r.durasi_rata_rata_menit || 10,
    kuotaTotal: r.kuota_total || 50,
    kuotaTerpakai: r.kuota_terpakai || 0,
    badgeColor: r.badge_color || 'emerald',
    iconName: r.icon_name || 'Stethoscope',
  };
}

function mapConfigRow(row: any) {
  const env = row.environment === 'tester' ? 'tester' : 'production';
  const baseUrl =
    row.base_url ||
    (env === 'production'
      ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev');

  return {
    id: row.id,
    kdFaskes: row.kd_faskes,
    namaFaskes: row.nama_faskes,
    consId: row.cons_id,
    secretKey: row.secret_key,
    userKey: row.user_key,
    consIdPcare: row.cons_id_pcare || row.cons_id || '',
    secretKeyPcare: row.secret_key_pcare || row.secret_key || '',
    userKeyPcare: row.user_key_pcare || '',
    consIdAntrol: row.cons_id_antrol || row.cons_id || '',
    secretKeyAntrol: row.secret_key_antrol || row.secret_key || '',
    userKeyAntrol: row.user_key_antrol || row.user_key || '',
    userPcareDev: row.dev_user,
    passPcareDev: row.dev_pass,
    environment: env,
    baseUrl,
    isOnline: row.is_online === 1 || row.is_online === true,
  };
}

/**
 * Get or create MySQL Connection Pool
 */
export function getMySqlPool(customConfig?: Partial<MySqlConfig>): mysql.Pool {
  if (customConfig) {
    hasCustomPoolConfig = true;
    currentConfig = { ...currentConfig, ...customConfig };
    if (activePool) {
      activePool.end().catch(() => {});
      activePool = null;
    }
    masterHospitalsSyncedInProcess = false;
    securityLogsSchemaVerifiedInProcess = false;
  }

  if (!activePool) {
    if (!hasCustomPoolConfig) {
      currentConfig = getDefaultMySqlConfig();
    }
    activePool = mysql.createPool({
      host: currentConfig.host || 'localhost',
      port: currentConfig.port || 3306,
      user: currentConfig.user,
      password: currentConfig.password || '',
      database: currentConfig.database || 'klinik_somban_medika_xx26',
      waitForConnections: true,
      connectionLimit: 10,
      queueLimit: 0,
      connectTimeout: 5000,
      ssl: currentConfig.ssl
        ? { rejectUnauthorized: process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false' }
        : undefined,
    });
  }

  return activePool;
}

/**
 * Test MySQL connection and retrieve server version directly from MySQL
 */
export async function testMySqlConnection() {
  const start = performance.now();

  try {
    let pool = getMySqlPool();
    let rows: any;
    try {
      [rows] = await pool.query('SELECT VERSION() as version');
    } catch (firstErr: any) {
      if (firstErr?.code === 'ECONNREFUSED' && (currentConfig.host || '').toLowerCase() === 'localhost') {
        pool = getMySqlPool({ host: '127.0.0.1' });
        [rows] = await pool.query('SELECT VERSION() as version');
      } else {
        throw firstErr;
      }
    }
    const latency = Math.round(performance.now() - start);

    lastConnectionStatus = {
      connected: true,
      version: rows[0]?.version || 'MySQL 8.0',
      testedAt: new Date().toISOString(),
      latencyMs: latency,
      error: undefined,
    };

    return {
      success: true,
      connected: true,
      version: rows[0]?.version,
      latencyMs: latency,
    };
  } catch (error: any) {
    const latency = Math.round(performance.now() - start);
    console.error('[MySQL test connection failed]', error);
    lastConnectionStatus = {
      connected: false,
      error: 'Koneksi ke layanan server data belum tersedia.',
      testedAt: new Date().toISOString(),
      latencyMs: latency,
    };

    return {
      success: false,
      connected: false,
      error: 'Koneksi ke layanan server data belum tersedia. Pastikan layanan server faskes aktif.',
      latencyMs: latency,
    };
  }
}

/**
 * Direct query execution on MySQL
 */
export async function executeQuery(sql: string, params: any[] = []) {
  const pool = getMySqlPool();
  const [results] = await pool.query(sql, params);
  return results;
}

/**
 * Initialize MySQL tables schema and initial seed data directly in MySQL
 */
export async function initMySqlSchema() {
  const schemaSql = `
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(50) PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      nama_lengkap VARCHAR(100) NOT NULL,
      role ENUM('ADMIN', 'ADMIN_BRIDGING', 'ADMIN_RME', 'DOKTER', 'PETUGAS_LOKET', 'PETUGAS_PENDAFTARAN', 'PETUGAS_FARMASI') NOT NULL,
      nip VARCHAR(30) NULL,
      kd_faskes VARCHAR(20) NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      last_login TIMESTAMP NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS poliklinik (
      kode VARCHAR(20) PRIMARY KEY,
      nama VARCHAR(100) NOT NULL,
      prefix VARCHAR(5) NOT NULL,
      dokter_nama VARCHAR(150) NOT NULL DEFAULT '',
      sip VARCHAR(100) NULL,
      ruang VARCHAR(100) NOT NULL,
      durasi_rata_rata_menit INT DEFAULT 10,
      kuota_total INT DEFAULT 50,
      kuota_terpakai INT DEFAULT 0,
      badge_color VARCHAR(50) DEFAULT 'emerald',
      icon_name VARCHAR(50) DEFAULT 'Stethoscope',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS patients (
      id VARCHAR(50) PRIMARY KEY,
      nik VARCHAR(16) NOT NULL,
      no_bpjs VARCHAR(20) NULL,
      nama VARCHAR(150) NOT NULL,
      tgl_lahir DATE NULL,
      jenis_kelamin ENUM('L', 'P') DEFAULT 'L',
      no_hp VARCHAR(25) NULL,
      alamat TEXT NULL,
      status_bpjs VARCHAR(50) DEFAULT 'AKTIF',
      jenis_peserta VARCHAR(100) NULL,
      faskes_tingkat_1 VARCHAR(150) NULL,
      kelas_rawat VARCHAR(50) NULL,
      encrypted_data LONGTEXT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_nik (nik),
      INDEX idx_no_bpjs (no_bpjs),
      INDEX idx_nama (nama)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS queues (
      id VARCHAR(50) PRIMARY KEY,
      nomor_antrean VARCHAR(20) NOT NULL,
      prefix VARCHAR(5) NOT NULL,
      nomor_urut INT NOT NULL,
      tipe_pasien ENUM('BPJS', 'UMUM') NOT NULL,
      poli_kode VARCHAR(20) NOT NULL,
      poli_nama VARCHAR(100) NOT NULL,
      dokter_nama VARCHAR(150) NULL,
      ruang_nama VARCHAR(50) NULL,
      patient_id VARCHAR(50) NULL,
      nik VARCHAR(16) NOT NULL,
      no_bpjs VARCHAR(20) NULL,
      nama_pasien VARCHAR(150) NOT NULL,
      status ENUM('MENUNGGU', 'DIPANGGIL', 'DILAYANI', 'SELESAI', 'DILEWATI', 'BATAL') DEFAULT 'MENUNGGU',
      waktu_daftar TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      waktu_dipanggil TIMESTAMP NULL,
      waktu_mulai_layanan TIMESTAMP NULL,
      waktu_selesai TIMESTAMP NULL,
      estimasi_waktu_tunggu_menit INT DEFAULT 10,
      estimasi_jam_panggil VARCHAR(50) NULL,
      bpjs_task_id INT DEFAULT 1,
      kode_booking VARCHAR(50) NULL,
      keluhan TEXT NULL,
      is_synced_bpjs BOOLEAN DEFAULT FALSE,
      panggilan_ke INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_poli_status (poli_kode, status),
      INDEX idx_waktu_daftar (waktu_daftar),
      INDEX idx_kode_booking (kode_booking)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS security_logs (
      id VARCHAR(50) PRIMARY KEY,
      timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      actor VARCHAR(100) NOT NULL,
      action VARCHAR(50) NOT NULL,
      target_patient_id VARCHAR(50) NULL,
      status ENUM('SUCCESS', 'DENIED', 'ERROR') NOT NULL DEFAULT 'SUCCESS',
      ip_address VARCHAR(50) NULL,
      details TEXT NOT NULL,
      INDEX idx_log_timestamp (timestamp),
      INDEX idx_log_action (action),
      INDEX idx_log_target_patient (target_patient_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS bridging_logs (
      id VARCHAR(50) PRIMARY KEY,
      timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      endpoint VARCHAR(255) NOT NULL,
      method VARCHAR(10) NOT NULL,
      request_header JSON NULL,
      request_payload JSON NULL,
      response_status INT NOT NULL,
      response_payload JSON NULL,
      duration_ms INT NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS faskes_config (
      id VARCHAR(50) PRIMARY KEY,
      kd_faskes VARCHAR(20) NOT NULL,
      nama_faskes VARCHAR(150) NOT NULL,
      cons_id VARCHAR(50) NOT NULL,
      secret_key VARCHAR(100) NOT NULL,
      user_key VARCHAR(100) NOT NULL,
      cons_id_pcare VARCHAR(50) NULL,
      secret_key_pcare VARCHAR(100) NULL,
      user_key_pcare VARCHAR(100) NULL,
      cons_id_antrol VARCHAR(50) NULL,
      secret_key_antrol VARCHAR(100) NULL,
      user_key_antrol VARCHAR(100) NULL,
      dev_user VARCHAR(50) NULL,
      dev_pass VARCHAR(50) NULL,
      environment ENUM('tester', 'production') DEFAULT 'production',
      base_url VARCHAR(255) NOT NULL,
      is_online TINYINT(1) NOT NULL DEFAULT 0,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS rs_rujukan (
      id VARCHAR(50) PRIMARY KEY,
      kode_faskes VARCHAR(20) NOT NULL UNIQUE,
      nama VARCHAR(200) NOT NULL,
      kelas ENUM('A', 'B', 'C', 'D', 'Khusus') NOT NULL DEFAULT 'B',
      jenis VARCHAR(80) NOT NULL DEFAULT 'RSUD',
      kota VARCHAR(120) NOT NULL,
      provinsi VARCHAR(120) NOT NULL,
      alamat TEXT NULL,
      telepon VARCHAR(50) NULL,
      is_bpjs TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_rs_provinsi (provinsi),
      INDEX idx_rs_kota (kota),
      INDEX idx_rs_nama (nama)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    CREATE TABLE IF NOT EXISTS pcare_visits (
      id VARCHAR(50) PRIMARY KEY,
      no_kunjungan VARCHAR(50) NULL,
      no_rujukan VARCHAR(50) NULL,
      queue_id VARCHAR(50) NULL,
      no_kartu VARCHAR(20) NOT NULL,
      nik VARCHAR(16) NULL,
      nama_pasien VARCHAR(150) NOT NULL,
      poli_kode VARCHAR(20) NOT NULL,
      poli_nama VARCHAR(100) NOT NULL,
      sistole INT DEFAULT 120,
      diastole INT DEFAULT 80,
      heart_rate INT DEFAULT 78,
      resp_rate INT DEFAULT 18,
      suhu VARCHAR(10) DEFAULT '36.5',
      berat_badan DECIMAL(5,2) NULL,
      tinggi_badan DECIMAL(5,2) NULL,
      kesadaran VARCHAR(10) DEFAULT '01',
      anamnesa TEXT NULL,
      diagnosa_kode VARCHAR(20) NOT NULL,
      diagnosa_nama VARCHAR(255) NOT NULL,
      terapi_obat TEXT NULL,
      status_pulang VARCHAR(80) NOT NULL,
      ppk_rujuk VARCHAR(20) NULL,
      nama_ppk_rujuk VARCHAR(200) NULL,
      poli_rujuk VARCHAR(20) NULL,
      tgl_rencana_rujuk VARCHAR(20) NULL,
      catatan_rujukan TEXT NULL,
      is_bridged TINYINT(1) NOT NULL DEFAULT 0,
      bridging_status VARCHAR(60) NOT NULL DEFAULT 'SAVED_MYSQL_PENDING_BRIDGING',
      bpjs_response JSON NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_pcare_nokunjungan (no_kunjungan),
      INDEX idx_pcare_nokartu (no_kartu),
      INDEX idx_pcare_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

    INSERT INTO poliklinik (kode, nama, prefix, dokter_nama, sip, ruang, durasi_rata_rata_menit, kuota_total, kuota_terpakai, badge_color, icon_name)
    VALUES
      ('UMU', 'Poli Umum', 'A', '', '', 'Ruang 01 (Lantai 1)', 10, 60, 0, 'emerald', 'Stethoscope'),
      ('GIG', 'Poli Gigi & Mulut', 'B', '', '', 'Ruang 02 (Lantai 1)', 15, 30, 0, 'blue', 'Smile'),
      ('KIA', 'Poli KIA & KB', 'C', '', '', 'Ruang 03 (Lantai 1)', 12, 40, 0, 'purple', 'HeartPulse'),
      ('FAR', 'Apotek & Farmasi', 'F', '', '', 'Loket Farmasi Utama', 6, 100, 0, 'amber', 'Pill')
    ON DUPLICATE KEY UPDATE nama = VALUES(nama);

  `;

  try {
    const pool = getMySqlPool();
    const statements = schemaSql.split(';').map((s) => s.trim()).filter(Boolean);
    for (const sql of statements) {
      await pool.query(sql);
    }

    const defaultHashedPwd = hashPassword('000000');
    await pool.query(
      `INSERT INTO users (id, username, password_hash, nama_lengkap, role, nip, kd_faskes, is_active)
       VALUES
         ('usr-1', '0195U091-dev', ?, 'Operator Bridging Antrean BPJS (Mobile JKN)', 'ADMIN_BRIDGING', '198805122010011001', '019U901', 1),
         ('usr-2', 'admin', ?, 'Administrator Rekam Medis (RME)', 'ADMIN_RME', '199003202015022002', '019U901', 1),
         ('usr-3', 'dr.machmujur', ?, 'Dokter Pemeriksa', 'DOKTER', '197508152002121003', '019U901', 1),
         ('usr-4', 'loket01', ?, 'Petugas Pendaftaran Loket 01', 'PETUGAS_LOKET', '199511252019032004', '019U901', 1),
         ('usr-5', 'farmasi01', ?, 'Petugas Farmasi & Apotek', 'PETUGAS_FARMASI', '199204102017011005', '019U901', 1)
       ON DUPLICATE KEY UPDATE nama_lengkap = VALUES(nama_lengkap)`,
      [defaultHashedPwd, defaultHashedPwd, defaultHashedPwd, defaultHashedPwd, defaultHashedPwd]
    );

    // Ensure is_online, user_key_pcare, and user_key_antrol columns exist on legacy faskes_config tables
    const [colRows]: [any, any] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'faskes_config'`
    );
    const existingCols = new Set((colRows || []).map((r: any) => String(r.COLUMN_NAME)));
    if (!existingCols.has('cons_id_pcare')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN cons_id_pcare VARCHAR(50) NULL AFTER user_key');
    }
    if (!existingCols.has('secret_key_pcare')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN secret_key_pcare VARCHAR(100) NULL AFTER cons_id_pcare');
    }
    if (!existingCols.has('user_key_pcare')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN user_key_pcare VARCHAR(100) NULL AFTER secret_key_pcare');
    }
    if (!existingCols.has('cons_id_antrol')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN cons_id_antrol VARCHAR(50) NULL AFTER user_key_pcare');
    }
    if (!existingCols.has('secret_key_antrol')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN secret_key_antrol VARCHAR(100) NULL AFTER cons_id_antrol');
    }
    if (!existingCols.has('user_key_antrol')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN user_key_antrol VARCHAR(100) NULL AFTER secret_key_antrol');
    }
    if (!existingCols.has('is_online')) {
      await pool.query('ALTER TABLE faskes_config ADD COLUMN is_online TINYINT(1) NOT NULL DEFAULT 0 AFTER base_url');
    }

    // Ensure target_patient_id & ip_address exist on legacy security_logs tables
    await ensureSecurityLogsSchema(pool, true);

    const storeSeed = readServerBpjsCredentialsStore();
    const defaultEnv = storeSeed.environment === 'tester' ? 'tester' : 'production';
    const envSeed = getEnvBpjsDefaults(defaultEnv);
    const seedConsIdPcare = envSeed.consIdPcare || '';
    const seedSecretPcare = envSeed.secretKeyPcare || '';
    const seedUserPcare = envSeed.userKeyPcare || '';
    const seedConsIdAntrol = envSeed.consIdAntrol || '';
    const seedSecretAntrol = envSeed.secretKeyAntrol || '';
    const seedUserAntrol = envSeed.userKeyAntrol || '';
    const seedDevUser = envSeed.userPcare || '';
    const seedDevPass = envSeed.passPcare || '';
    const seedBaseUrl =
      defaultEnv === 'production'
        ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
        : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';

    await pool.query(
      `INSERT INTO faskes_config (
         id, kd_faskes, nama_faskes,
         cons_id, secret_key, user_key,
         cons_id_pcare, secret_key_pcare, user_key_pcare,
         cons_id_antrol, secret_key_antrol, user_key_antrol,
         dev_user, dev_pass, environment, base_url, is_online
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         base_url = IF(base_url LIKE '%vclaim%' OR base_url = '' OR base_url IS NULL, VALUES(base_url), base_url),
         cons_id_pcare = COALESCE(NULLIF(cons_id_pcare, ''), VALUES(cons_id_pcare)),
         secret_key_pcare = COALESCE(NULLIF(secret_key_pcare, ''), VALUES(secret_key_pcare)),
         user_key_pcare = COALESCE(NULLIF(user_key_pcare, ''), VALUES(user_key_pcare)),
         cons_id_antrol = COALESCE(NULLIF(cons_id_antrol, ''), VALUES(cons_id_antrol)),
         secret_key_antrol = COALESCE(NULLIF(secret_key_antrol, ''), VALUES(secret_key_antrol)),
         user_key_antrol = COALESCE(NULLIF(user_key_antrol, ''), VALUES(user_key_antrol))`,
      [
        'cfg-default',
        '019U901',
        'KLINIK SOMBAN MEDIKA',
        seedConsIdAntrol || seedConsIdPcare,
        seedSecretAntrol || seedSecretPcare,
        seedUserAntrol,
        seedConsIdPcare,
        seedSecretPcare,
        seedUserPcare,
        seedConsIdAntrol,
        seedSecretAntrol,
        seedUserAntrol,
        seedDevUser,
        seedDevPass,
        defaultEnv,
        seedBaseUrl,
        0,
      ]
    );

    // Sync rs_rujukan master list across all 38 provinces (including newly added Sidoarjo & sekitarnya hospitals)
    const [rsCount]: [any, any] = await pool.query('SELECT COUNT(*) AS cnt FROM rs_rujukan');
    if (!masterHospitalsSyncedInProcess || (rsCount[0]?.cnt || 0) < INDONESIA_REFERRAL_HOSPITALS.length) {
      await seedReferralHospitalsToPool(pool);
    }

    return { success: true, message: 'Schema tabel MySQL berhasil diverifikasi/dibuat di database' };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

async function seedReferralHospitalsToPool(pool: mysql.Pool) {
  if (INDONESIA_REFERRAL_HOSPITALS.length === 0) return;
  const values = INDONESIA_REFERRAL_HOSPITALS.map((rs) => [
    `rs-${rs.kodeFaskes.toLowerCase()}`,
    rs.kodeFaskes,
    rs.nama,
    rs.kelas,
    rs.jenis,
    rs.kota,
    rs.provinsi,
    rs.alamat || null,
    rs.telepon || null,
    rs.isBpjs === false ? 0 : 1,
  ]);

  await pool.query(
    `INSERT IGNORE INTO rs_rujukan
      (id, kode_faskes, nama, kelas, jenis, kota, provinsi, alamat, telepon, is_bpjs)
     VALUES ?`,
    [values]
  );
  masterHospitalsSyncedInProcess = true;
}

async function ensureSecurityLogsSchema(pool: mysql.Pool, force = false) {
  if (securityLogsSchemaVerifiedInProcess && !force) return;
  try {
    const [secColRows]: [any, any] = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'security_logs'`
    );
    const secCols = new Set((secColRows || []).map((r: any) => String(r.COLUMN_NAME).toLowerCase()));
    if (secCols.size === 0) {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS security_logs (
          id VARCHAR(50) PRIMARY KEY,
          timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          actor VARCHAR(100) NOT NULL,
          action VARCHAR(50) NOT NULL,
          target_patient_id VARCHAR(50) NULL,
          status ENUM('SUCCESS', 'DENIED', 'ERROR') NOT NULL DEFAULT 'SUCCESS',
          ip_address VARCHAR(50) NULL,
          details TEXT NOT NULL,
          INDEX idx_log_timestamp (timestamp),
          INDEX idx_log_action (action),
          INDEX idx_log_target_patient (target_patient_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    } else {
      if (!secCols.has('target_patient_id')) {
        await pool.query('ALTER TABLE security_logs ADD COLUMN target_patient_id VARCHAR(50) NULL AFTER action');
      }
      if (!secCols.has('ip_address')) {
        await pool.query('ALTER TABLE security_logs ADD COLUMN ip_address VARCHAR(50) NULL AFTER status');
      }
    }
    securityLogsSchemaVerifiedInProcess = true;
  } catch {
    // Allow retry on next call if transient DB issue occurs
  }
}

/**
 * Complete MySQL database service (Direct MySQL only - No Local Storage / No In-Memory Fallback)
 */
export const mySqlDb = {
  getStatus() {
    return {
      ...lastConnectionStatus,
      config: {
        host: currentConfig.host,
        port: currentConfig.port,
        user: currentConfig.user,
        database: currentConfig.database,
        ssl: currentConfig.ssl,
      },
    };
  },

  async getAllData(): Promise<{
    source: 'MYSQL';
    patients: Patient[];
    queues: QueueItem[];
    config: any;
    securityLogs: AuditSecurityLog[];
    bridgingLogs: BridgingLog[];
    poliList: PoliInfo[];
  }> {
    try {
      let pool = getMySqlPool();
      let patients: any;
      try {
        [patients] = await pool.query('SELECT * FROM patients ORDER BY created_at DESC');
      } catch (firstErr: any) {
        if (firstErr?.code === 'ECONNREFUSED' && (currentConfig.host || '').toLowerCase() === 'localhost') {
          pool = getMySqlPool({ host: '127.0.0.1' });
          [patients] = await pool.query('SELECT * FROM patients ORDER BY created_at DESC');
        } else {
          throw firstErr;
        }
      }
      const [queues]: [any, any] = await pool.query('SELECT * FROM queues ORDER BY waktu_daftar ASC');
      const [configRows]: [any, any] = await pool.query('SELECT * FROM faskes_config LIMIT 1');
      const [secLogs]: [any, any] = await pool.query('SELECT * FROM security_logs ORDER BY timestamp DESC LIMIT 50');
      const [brLogs]: [any, any] = await pool.query('SELECT * FROM bridging_logs ORDER BY timestamp DESC LIMIT 50');
      const [poliRows]: [any, any] = await pool.query('SELECT * FROM poliklinik ORDER BY prefix ASC');

      lastConnectionStatus.connected = true;
      lastConnectionStatus.testedAt = new Date().toISOString();
      lastConnectionStatus.error = undefined;

      return {
        source: 'MYSQL',
        patients: (patients || []).map((p: any) => ({
          id: p.id,
          nik: p.nik,
          noBpjs: p.no_bpjs || '',
          nama: p.nama,
          tglLahir: p.tgl_lahir ? new Date(p.tgl_lahir).toISOString().split('T')[0] : '',
          jenisKelamin: p.jenis_kelamin || 'L',
          noHp: p.no_hp || '',
          alamat: p.alamat || '',
          statusBpjs: p.status_bpjs || 'AKTIF',
          jenisPeserta: p.jenis_peserta || '',
          faskesTingkat1: p.faskes_tingkat_1 || '',
          kelasRawat: p.kelas_rawat || '',
          createdAt: p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString(),
          encryptedData: p.encrypted_data || '',
        })),
        queues: (queues || []).map((q: any) => ({
          id: q.id,
          nomorAntrean: q.nomor_antrean,
          prefix: q.prefix,
          nomorUrut: q.nomor_urut,
          tipePasien: q.tipe_pasien,
          poliKode: q.poli_kode,
          poliNama: q.poli_nama,
          dokterNama: q.dokter_nama || '',
          ruangNama: q.ruang_nama || '',
          patientId: q.patient_id,
          nik: q.nik,
          noBpjs: q.no_bpjs,
          namaPasien: q.nama_pasien,
          status: q.status,
          waktuDaftar: q.waktu_daftar ? new Date(q.waktu_daftar).toISOString() : new Date().toISOString(),
          waktuDipanggil: q.waktu_dipanggil ? new Date(q.waktu_dipanggil).toISOString() : undefined,
          waktuMulaiLayanan: q.waktu_mulai_layanan ? new Date(q.waktu_mulai_layanan).toISOString() : undefined,
          waktuSelesai: q.waktu_selesai ? new Date(q.waktu_selesai).toISOString() : undefined,
          estimasiWaktuTungguMenit: q.estimasi_waktu_tunggu_menit || 10,
          estimasiJamPanggil: q.estimasi_jam_panggil || '',
          bpjsTaskId: q.bpjs_task_id || 1,
          kodeBooking: q.kode_booking || '',
          keluhan: q.keluhan || '',
          isSyncedBpjs: q.is_synced_bpjs === 1,
          panggilanKe: q.panggilan_ke || 0,
        })),
        config: configRows && configRows.length > 0 ? mapConfigRow(configRows[0]) : null,
        securityLogs: secLogs || [],
        bridgingLogs: brLogs || [],
        poliList: (poliRows || []).map(mapPoliRow),
      };
    } catch (e: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = e?.message;
      return {
        source: 'MYSQL',
        patients: [],
        queues: [],
        config: null,
        securityLogs: [],
        bridgingLogs: [],
        poliList: [],
      };
    }
  },

  async addQueue(queueItem: QueueItem) {
    const pool = getMySqlPool();
    const sql = `
      INSERT INTO queues (
        id, nomor_antrean, prefix, nomor_urut, tipe_pasien, poli_kode, poli_nama,
        dokter_nama, ruang_nama, patient_id, nik, no_bpjs, nama_pasien, status,
        waktu_daftar, estimasi_waktu_tunggu_menit, estimasi_jam_panggil,
        bpjs_task_id, kode_booking, keluhan, is_synced_bpjs, panggilan_ke
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE status = VALUES(status), bpjs_task_id = VALUES(bpjs_task_id)
    `;
    await pool.query(sql, [
      queueItem.id,
      queueItem.nomorAntrean,
      queueItem.prefix,
      queueItem.nomorUrut,
      queueItem.tipePasien,
      queueItem.poliKode,
      queueItem.poliNama,
      queueItem.dokterNama || '',
      queueItem.ruangNama || '',
      queueItem.patientId || null,
      queueItem.nik,
      queueItem.noBpjs || null,
      queueItem.namaPasien,
      queueItem.status,
      queueItem.waktuDaftar ? new Date(queueItem.waktuDaftar) : new Date(),
      queueItem.estimasiWaktuTungguMenit || 10,
      queueItem.estimasiJamPanggil || '',
      queueItem.bpjsTaskId || 1,
      queueItem.kodeBooking || '',
      queueItem.keluhan || '',
      queueItem.isSyncedBpjs ? 1 : 0,
      queueItem.panggilanKe || 0,
    ]);
    lastConnectionStatus.connected = true;
    return queueItem;
  },

  async updateQueue(id: string, updates: Partial<QueueItem>) {
    const pool = getMySqlPool();
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.status) { fields.push('status = ?'); values.push(updates.status); }
    if (updates.waktuDipanggil) { fields.push('waktu_dipanggil = ?'); values.push(new Date(updates.waktuDipanggil)); }
    if (updates.waktuMulaiLayanan) { fields.push('waktu_mulai_layanan = ?'); values.push(new Date(updates.waktuMulaiLayanan)); }
    if (updates.waktuSelesai) { fields.push('waktu_selesai = ?'); values.push(new Date(updates.waktuSelesai)); }
    if (updates.panggilanKe !== undefined) { fields.push('panggilan_ke = ?'); values.push(updates.panggilanKe); }
    if (updates.bpjsTaskId !== undefined) { fields.push('bpjs_task_id = ?'); values.push(updates.bpjsTaskId); }
    if (updates.isSyncedBpjs !== undefined) { fields.push('is_synced_bpjs = ?'); values.push(updates.isSyncedBpjs ? 1 : 0); }

    if (fields.length > 0) {
      values.push(id);
      await pool.query(`UPDATE queues SET ${fields.join(', ')} WHERE id = ?`, values);
      lastConnectionStatus.connected = true;
    }
  },

  async addPatient(patient: Patient) {
    const pool = getMySqlPool();
    const sql = `
      INSERT INTO patients (
        id, nik, no_bpjs, nama, tgl_lahir, jenis_kelamin, no_hp, alamat,
        status_bpjs, jenis_peserta, faskes_tingkat_1, kelas_rawat, encrypted_data, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE nama = VALUES(nama), no_hp = VALUES(no_hp)
    `;
    await pool.query(sql, [
      patient.id,
      patient.nik,
      patient.noBpjs || '',
      patient.nama,
      patient.tglLahir || null,
      patient.jenisKelamin,
      patient.noHp || '',
      patient.alamat || '',
      patient.statusBpjs || 'AKTIF',
      patient.jenisPeserta || '',
      patient.faskesTingkat1 || '',
      patient.kelasRawat || '',
      patient.encryptedData || '',
      patient.createdAt ? new Date(patient.createdAt) : new Date(),
    ]);
    lastConnectionStatus.connected = true;
    return patient;
  },

  async addSecurityLog(log: AuditSecurityLog) {
    const pool = getMySqlPool();
    const insertWithFullColumns = async () => {
      await pool.query(
        'INSERT INTO security_logs (id, timestamp, actor, action, target_patient_id, status, ip_address, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          log.id,
          log.timestamp ? new Date(log.timestamp) : new Date(),
          log.actor,
          log.action,
          log.targetPatientId || null,
          log.status,
          log.ipAddress || null,
          log.details,
        ]
      );
    };

    try {
      await ensureSecurityLogsSchema(pool);
      await insertWithFullColumns();
      lastConnectionStatus.connected = true;
    } catch (err: any) {
      if (err?.errno === 1054 || err?.code === 'ER_BAD_FIELD_ERROR') {
        try {
          await ensureSecurityLogsSchema(pool, true);
          await insertWithFullColumns();
          lastConnectionStatus.connected = true;
          return;
        } catch {
          // Final fallback for restricted DB accounts without ALTER privilege
          await pool
            .query(
              'INSERT INTO security_logs (id, timestamp, actor, action, status, details) VALUES (?, ?, ?, ?, ?, ?)',
              [
                log.id,
                log.timestamp ? new Date(log.timestamp) : new Date(),
                log.actor,
                log.action,
                log.status,
                log.details,
              ]
            )
            .catch(() => {});
        }
      }
    }
  },

  async addBridgingLog(log: BridgingLog) {
    try {
      const pool = getMySqlPool();
      await pool.query(
        'INSERT INTO bridging_logs (id, timestamp, endpoint, method, request_header, request_payload, response_status, response_payload, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          log.id,
          log.timestamp ? new Date(log.timestamp) : new Date(),
          log.endpoint,
          log.method,
          JSON.stringify(log.requestHeader || {}),
          log.requestPayload ? JSON.stringify(log.requestPayload) : null,
          log.responseStatus,
          JSON.stringify(log.responsePayload || {}),
          log.durationMs || 0,
        ]
      );
      lastConnectionStatus.connected = true;
    } catch {
      // Ignored
    }
  },

  async updateConfig(config: Partial<BpjsBridgingConfig>) {
    const pool = getMySqlPool();
    const fields: string[] = [];
    const vals: any[] = [];
    const isUnmasked = (v?: string) => Boolean(v && v.trim() && !v.includes('••••'));

    if (isUnmasked(config.consIdAntrol) || isUnmasked(config.consId)) {
      const antrolCons = (isUnmasked(config.consIdAntrol) ? config.consIdAntrol! : config.consId!).trim();
      fields.push('cons_id = ?'); vals.push(antrolCons);
      fields.push('cons_id_antrol = ?'); vals.push(antrolCons);
    }
    if (isUnmasked(config.consIdPcare)) {
      fields.push('cons_id_pcare = ?');
      vals.push(config.consIdPcare!.trim());
    }
    if (isUnmasked(config.secretKeyAntrol) || isUnmasked(config.secretKey)) {
      const antrolSecret = (isUnmasked(config.secretKeyAntrol) ? config.secretKeyAntrol! : config.secretKey!).trim();
      fields.push('secret_key = ?'); vals.push(antrolSecret);
      fields.push('secret_key_antrol = ?'); vals.push(antrolSecret);
    }
    if (isUnmasked(config.secretKeyPcare)) {
      fields.push('secret_key_pcare = ?');
      vals.push(config.secretKeyPcare!.trim());
    }
    if (isUnmasked(config.userKeyAntrol) || isUnmasked(config.userKey)) {
      const antrolVal = (isUnmasked(config.userKeyAntrol) ? config.userKeyAntrol! : config.userKey!).trim();
      fields.push('user_key = ?'); vals.push(antrolVal);
      fields.push('user_key_antrol = ?'); vals.push(antrolVal);
    }
    if (isUnmasked(config.userKeyPcare)) {
      fields.push('user_key_pcare = ?');
      vals.push(config.userKeyPcare!.trim());
    }
    if (config.kdFaskes) { fields.push('kd_faskes = ?'); vals.push(config.kdFaskes.trim()); }
    if (config.namaFaskes) { fields.push('nama_faskes = ?'); vals.push(config.namaFaskes.trim()); }
    if (config.environment) { fields.push('environment = ?'); vals.push(config.environment); }
    if (config.userPcareDev !== undefined && !config.userPcareDev.includes('••••')) {
      fields.push('dev_user = ?');
      vals.push(config.userPcareDev.trim());
    }
    if (isUnmasked(config.passPcareDev)) { fields.push('dev_pass = ?'); vals.push(config.passPcareDev!.trim()); }
    if (config.baseUrl) {
      fields.push('base_url = ?');
      vals.push(config.baseUrl.trim());
    }
    if (config.isOnline !== undefined) {
      fields.push('is_online = ?');
      vals.push(config.isOnline ? 1 : 0);
    }

    if (fields.length > 0) {
      vals.push('cfg-default');
      await pool.query(`UPDATE faskes_config SET ${fields.join(', ')} WHERE id = ?`, vals);
      lastConnectionStatus.connected = true;
    }
  },

  async authenticateUser(username: string, password: string): Promise<{
    success: boolean;
    message: string;
    user?: any;
    source: string;
    statusCode?: number;
    errorCode?: string;
  }> {
    const queryUser = async (pool: mysql.Pool) => {
      const [rows]: [any, any] = await pool.query(
        'SELECT id, username, password_hash, nama_lengkap, role, nip, kd_faskes, is_active FROM users WHERE username = ? LIMIT 1',
        [username.trim()]
      );
      return rows;
    };

    try {
      let pool = getMySqlPool();
      let rows: any[];

      try {
        rows = await queryUser(pool);
      } catch (firstErr: any) {
        if (firstErr?.code === 'ECONNREFUSED' && (currentConfig.host || '').toLowerCase() === 'localhost') {
          pool = getMySqlPool({ host: '127.0.0.1' });
          rows = await queryUser(pool);
        } else if (firstErr?.code === 'ER_NO_SUCH_TABLE' || firstErr?.errno === 1146) {
          const initRes = await initMySqlSchema();
          if (!initRes.success) throw firstErr;
          rows = await queryUser(pool);
        } else {
          throw firstErr;
        }
      }

      if (rows && rows.length > 0) {
        lastConnectionStatus.connected = true;
        const user = rows[0];
        if (!user.is_active) {
          return {
            success: false,
            message: 'Akun petugas berstatus non-aktif',
            source: 'MYSQL',
            statusCode: 403,
          };
        }

        const isPasswordValid = verifyPassword(password, user.password_hash);
        if (isPasswordValid) {
          if (user.password_hash && !String(user.password_hash).startsWith('scrypt$')) {
            await pool
              .query('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(password), user.id])
              .catch(() => {});
          }
          await pool.query('UPDATE users SET last_login = NOW() WHERE id = ?', [user.id]).catch(() => {});

          await this.addSecurityLog({
            id: `sec-auth-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: `${user.nama_lengkap} (${user.role})`,
            action: 'LOGIN',
            status: 'SUCCESS',
            details: `Otentikasi petugas berhasil diverifikasi untuk user: ${username}`,
          });

          const mustChange = verifyPassword('000000', user.password_hash) || password === '000000';
          const safeUser = {
            id: user.id,
            username: user.username,
            namaLengkap: user.nama_lengkap || user.username || 'Petugas Faskes',
            nama_lengkap: user.nama_lengkap,
            role: user.role,
            nip: user.nip || '',
            kdFaskes: user.kd_faskes || '019U901',
            isActive: Boolean(user.is_active),
            lastLogin: user.last_login || new Date().toISOString(),
            mustChangePassword: mustChange,
          };

          return {
            success: true,
            message: safeUser.mustChangePassword
              ? 'Login berhasil. Password Anda masih default (000000). Harap ganti password demi keamanan.'
              : 'Otentikasi berhasil',
            user: safeUser,
            source: 'MYSQL',
            statusCode: 200,
          };
        } else {
          return {
            success: false,
            message: 'Password yang dimasukkan tidak sesuai',
            source: 'MYSQL',
            statusCode: 401,
          };
        }
      }

      return {
        success: false,
        message: 'Username petugas tidak ditemukan',
        source: 'MYSQL',
        statusCode: 401,
      };
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
      const errCode = String(err?.code || err?.errno || 'MYSQL_ERROR');
      console.error('[MySQL authenticateUser failed]', {
        code: err?.code,
        errno: err?.errno,
        host: currentConfig.host,
        port: currentConfig.port,
        database: currentConfig.database,
        hasUser: Boolean(currentConfig.user),
      });

      let friendlyMessage = 'Layanan otentikasi database MySQL sedang tidak dapat dijangkau.';
      if (err?.code === 'ER_ACCESS_DENIED_ERROR' || err?.errno === 1045) {
        friendlyMessage = 'Akses database MySQL ditolak (periksa MYSQL_USER / MYSQL_PASSWORD di file .env server).';
      } else if (err?.code === 'ER_BAD_DB_ERROR' || err?.errno === 1049) {
        friendlyMessage = `Database MySQL '${currentConfig.database}' belum ditemukan di server.`;
      } else if (err?.code === 'ECONNREFUSED' || err?.code === 'ETIMEDOUT') {
        friendlyMessage = 'Server MySQL/MariaDB tidak merespons atau belum berjalan di VPS.';
      } else if (err?.code === 'ER_NO_SUCH_TABLE' || err?.errno === 1146) {
        friendlyMessage = 'Tabel users belum tersedia di database MySQL (impor schema.sql terlebih dahulu).';
      } else if (err?.code === 'ER_BAD_FIELD_ERROR' || err?.errno === 1054) {
        friendlyMessage = 'Struktur kolom tabel users di MySQL belum sesuai dengan skema aplikasi.';
      }

      return {
        success: false,
        message: friendlyMessage,
        source: 'MYSQL',
        statusCode: 503,
        errorCode: errCode,
      };
    }
  },

  async changePassword(username: string, oldPassword: string, newPassword: string): Promise<{
    success: boolean;
    message: string;
    user?: any;
  }> {
    if (!newPassword || newPassword.trim().length < 6) {
      return { success: false, message: 'Password baru minimal 6 karakter' };
    }
    if (newPassword.trim() === '000000') {
      return { success: false, message: 'Password baru tidak boleh menggunakan password default (000000)' };
    }
    if (!oldPassword) {
      return { success: false, message: 'Password lama wajib diisi untuk verifikasi' };
    }

    const pool = getMySqlPool();
    const [rows]: [any, any] = await pool.query(
      'SELECT id, username, password_hash, nama_lengkap, role, nip, kd_faskes, is_active FROM users WHERE username = ? LIMIT 1',
      [username.trim()]
    );

    if (!rows || rows.length === 0) {
      return { success: false, message: 'Akun user tidak ditemukan' };
    }

    const u = rows[0];
    if (!verifyPassword(oldPassword, u.password_hash)) {
      return { success: false, message: 'Password lama tidak sesuai' };
    }

    const hashedNewPassword = hashPassword(newPassword.trim());
    const [res]: [any, any] = await pool.query(
      'UPDATE users SET password_hash = ? WHERE username = ?',
      [hashedNewPassword, username.trim()]
    );

    if (res.affectedRows > 0) {
      lastConnectionStatus.connected = true;

      await this.addSecurityLog({
        id: `sec-pwd-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: `${u.nama_lengkap} (${username})`,
        action: 'KEY_ROTATE',
        status: 'SUCCESS',
        details: `Password akun '${username}' berhasil diperbarui`,
      });

      const safeUser = {
        id: u.id,
        username: u.username,
        namaLengkap: u.nama_lengkap || username,
        nama_lengkap: u.nama_lengkap,
        role: u.role,
        nip: u.nip || '',
        kdFaskes: u.kd_faskes || '019U901',
        isActive: Boolean(u.is_active ?? true),
        mustChangePassword: false,
      };

      return {
        success: true,
        message: 'Password baru berhasil disimpan.',
        user: safeUser,
      };
    }

    return { success: false, message: 'Gagal memperbarui password' };
  },

  async resetPassword(username: string, resetBy: string = 'Administrator RME', targetPassword?: string): Promise<{
    success: boolean;
    message: string;
  }> {
    const newPassword = (targetPassword || '000000').trim();
    if (newPassword.length < 6) {
      return { success: false, message: 'Password reset minimal 6 karakter' };
    }
    const hashedPassword = hashPassword(newPassword);
    const pool = getMySqlPool();
    const [res]: [any, any] = await pool.query(
      'UPDATE users SET password_hash = ? WHERE username = ?',
      [hashedPassword, username.trim()]
    );

    if (res.affectedRows > 0) {
      lastConnectionStatus.connected = true;

      await this.addSecurityLog({
        id: `sec-reset-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actor: resetBy,
        action: 'KEY_ROTATE',
        status: 'SUCCESS',
        details: `Reset password akun '${username}' dilakukan oleh administrator`,
      });

      return {
        success: true,
        message: `Password akun '${username}' berhasil di-reset`,
      };
    }

    return { success: false, message: 'User tidak ditemukan' };
  },

  async getUserByUsernameSafe(username: string) {
    try {
      const pool = getMySqlPool();
      const [rows]: [any, any] = await pool.query(
        'SELECT id, username, password_hash, nama_lengkap, role, nip, kd_faskes, is_active FROM users WHERE username = ? LIMIT 1',
        [username.trim()]
      );
      if (rows && rows.length > 0) {
        lastConnectionStatus.connected = true;
        const u = rows[0];
        return {
          id: String(u.id),
          username: String(u.username),
          namaLengkap: String(u.nama_lengkap || u.username),
          role: String(u.role),
          nip: String(u.nip || ''),
          kdFaskes: String(u.kd_faskes || '019U901'),
          isActive: Boolean(u.is_active ?? true),
          mustChangePassword: verifyPassword('000000', u.password_hash),
        };
      }
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
    }
    return null;
  },

  async getUsers() {
    try {
      const pool = getMySqlPool();
      const [rows]: [any, any] = await pool.query(
        'SELECT id, username, nama_lengkap, role, nip, kd_faskes, is_active, last_login, created_at FROM users ORDER BY id ASC'
      );
      if (rows && rows.length > 0) {
        lastConnectionStatus.connected = true;
        return rows;
      }
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
    }
    return [];
  },

  async updateUser(id: string, updates: { namaLengkap?: string; nip?: string; role?: any; isActive?: boolean }) {
    const pool = getMySqlPool();
    const fields: string[] = [];
    const params: any[] = [];
    if (updates.namaLengkap !== undefined) {
      fields.push('`nama_lengkap` = ?');
      params.push(updates.namaLengkap.trim());
    }
    if (updates.nip !== undefined) {
      fields.push('`nip` = ?');
      params.push(updates.nip.trim());
    }
    if (updates.role !== undefined) {
      fields.push('`role` = ?');
      params.push(updates.role);
    }
    if (updates.isActive !== undefined) {
      fields.push('`is_active` = ?');
      params.push(updates.isActive ? 1 : 0);
    }

    if (fields.length > 0) {
      params.push(id);
      params.push(id);
      await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ? OR username = ?`, params);
      lastConnectionStatus.connected = true;
    }

    return { success: true, message: 'Data petugas berhasil diperbarui' };
  },

  async getPoliList(): Promise<PoliInfo[]> {
    try {
      const pool = getMySqlPool();
      const [rows]: [any, any] = await pool.query('SELECT * FROM poliklinik ORDER BY prefix ASC');
      if (rows && rows.length > 0) {
        lastConnectionStatus.connected = true;
        return rows.map(mapPoliRow);
      }
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
    }
    return [];
  },

  async updatePoli(kode: string, updates: Partial<PoliInfo>) {
    const pool = getMySqlPool();
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.nama) { fields.push('nama = ?'); values.push(updates.nama); }
    if (updates.prefix) { fields.push('prefix = ?'); values.push(updates.prefix); }
    if (updates.dokter !== undefined) { fields.push('dokter_nama = ?'); values.push(updates.dokter); }
    if (updates.sip !== undefined) { fields.push('sip = ?'); values.push(updates.sip); }
    if (updates.ruang) { fields.push('ruang = ?'); values.push(updates.ruang); }
    if (updates.durasiRataRataMenit) { fields.push('durasi_rata_rata_menit = ?'); values.push(updates.durasiRataRataMenit); }
    if (updates.kuotaTotal) { fields.push('kuota_total = ?'); values.push(updates.kuotaTotal); }
    if (updates.kuotaTerpakai !== undefined) { fields.push('kuota_terpakai = ?'); values.push(updates.kuotaTerpakai); }

    if (fields.length > 0) {
      values.push(kode);
      await pool.query(`UPDATE poliklinik SET ${fields.join(', ')} WHERE kode = ?`, values);
      lastConnectionStatus.connected = true;
    }

    return { success: true, message: 'Poliklinik berhasil diperbarui' };
  },

  async getReferralHospitals(search?: string, province?: string): Promise<{
    source: 'MYSQL';
    hospitals: ReferralHospital[];
    error?: string;
  }> {
    const cleanSearch = (search || '').trim().toLowerCase();
    const cleanProv = (province || '').trim();

    try {
      const pool = getMySqlPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS rs_rujukan (
          id VARCHAR(50) PRIMARY KEY,
          kode_faskes VARCHAR(20) NOT NULL UNIQUE,
          nama VARCHAR(200) NOT NULL,
          kelas ENUM('A', 'B', 'C', 'D', 'Khusus') NOT NULL DEFAULT 'B',
          jenis VARCHAR(80) NOT NULL DEFAULT 'RSUD',
          kota VARCHAR(120) NOT NULL,
          provinsi VARCHAR(120) NOT NULL,
          alamat TEXT NULL,
          telepon VARCHAR(50) NULL,
          is_bpjs TINYINT(1) NOT NULL DEFAULT 1,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_rs_provinsi (provinsi),
          INDEX idx_rs_kota (kota),
          INDEX idx_rs_nama (nama)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);

      const [countRows]: [any, any] = await pool.query('SELECT COUNT(*) AS cnt FROM rs_rujukan');
      if (!masterHospitalsSyncedInProcess || (countRows[0]?.cnt || 0) < INDONESIA_REFERRAL_HOSPITALS.length) {
        await seedReferralHospitalsToPool(pool);
      }

      const whereClauses: string[] = [];
      const params: any[] = [];
      if (cleanProv && cleanProv !== 'ALL') {
        whereClauses.push('provinsi = ?');
        params.push(cleanProv);
      }
      if (cleanSearch) {
        whereClauses.push('(LOWER(nama) LIKE ? OR LOWER(kode_faskes) LIKE ? OR LOWER(kota) LIKE ? OR LOWER(provinsi) LIKE ? OR LOWER(COALESCE(alamat, \'\')) LIKE ?)');
        const likeTerm = `%${cleanSearch}%`;
        params.push(likeTerm, likeTerm, likeTerm, likeTerm, likeTerm);
      }

      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
      const [rows]: [any, any] = await pool.query(
        `SELECT * FROM rs_rujukan ${whereSql} ORDER BY provinsi = 'Jawa Timur' DESC, kota LIKE '%Sidoarjo%' DESC, (kota LIKE '%Surabaya%' OR kota LIKE '%Mojokerto%' OR kota LIKE '%Pasuruan%' OR kota LIKE '%Gresik%') DESC, provinsi ASC, nama ASC`,
        params
      );

      lastConnectionStatus.connected = true;
      return {
        source: 'MYSQL',
        hospitals: (rows || []).map((r: any) => ({
          id: r.id,
          kodeFaskes: r.kode_faskes,
          nama: r.nama,
          kelas: r.kelas || 'B',
          jenis: r.jenis || 'RSUD',
          kota: r.kota,
          provinsi: r.provinsi,
          alamat: r.alamat || '',
          telepon: r.telepon || '',
          isBpjs: r.is_bpjs === 1,
        })),
      };
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
      return {
        source: 'MYSQL',
        hospitals: [],
        error: err?.message || 'Daftar RS Rujukan tidak dapat dimuat saat ini',
      };
    }
  },

  async addReferralHospital(hospital: ReferralHospital): Promise<{
    success: boolean;
    source?: 'MYSQL';
    hospital?: ReferralHospital;
    message: string;
  }> {
    try {
      const pool = getMySqlPool();
      const id = hospital.id || `rs-${Date.now()}`;
      const kodeFaskes = hospital.kodeFaskes.trim().toUpperCase();
      const nama = hospital.nama.trim();
      const kelas = hospital.kelas || 'B';
      const jenis = (hospital.jenis || 'RSUD').trim();
      const kota = hospital.kota.trim();
      const provinsi = hospital.provinsi.trim();
      const alamat = (hospital.alamat || '').trim() || null;
      const telepon = (hospital.telepon || '').trim() || null;
      const isBpjs = hospital.isBpjs === false ? 0 : 1;

      await pool.query(
        `INSERT INTO rs_rujukan
          (id, kode_faskes, nama, kelas, jenis, kota, provinsi, alamat, telepon, is_bpjs)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           nama = VALUES(nama),
           kelas = VALUES(kelas),
           jenis = VALUES(jenis),
           kota = VALUES(kota),
           provinsi = VALUES(provinsi),
           alamat = VALUES(alamat),
           telepon = VALUES(telepon),
           is_bpjs = VALUES(is_bpjs)`,
        [id, kodeFaskes, nama, kelas, jenis, kota, provinsi, alamat, telepon, isBpjs]
      );

      lastConnectionStatus.connected = true;
      return {
        success: true,
        source: 'MYSQL',
        hospital: {
          id,
          kodeFaskes,
          nama,
          kelas,
          jenis,
          kota,
          provinsi,
          alamat: alamat || '',
          telepon: telepon || '',
          isBpjs: isBpjs === 1,
        },
        message: `RS Rujukan "${nama}" (${kodeFaskes}) berhasil disimpan.`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Gagal menyimpan RS Rujukan: ${err?.message || 'Server tidak aktif'}`,
      };
    }
  },

  async seedAllReferralHospitals() {
    try {
      const pool = getMySqlPool();
      await seedReferralHospitalsToPool(pool);
      const [cnt]: [any, any] = await pool.query('SELECT COUNT(*) AS total FROM rs_rujukan');
      return {
        success: true,
        total: cnt[0]?.total || INDONESIA_REFERRAL_HOSPITALS.length,
        message: 'Master RS Rujukan seluruh Indonesia berhasil disinkronkan.',
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Gagal sinkronisasi RS Rujukan: ${err?.message || 'Koneksi gagal'}`,
      };
    }
  },

  async ensurePcareVisitsTable(pool: mysql.Pool) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pcare_visits (
        id VARCHAR(50) PRIMARY KEY,
        no_kunjungan VARCHAR(50) NULL,
        no_rujukan VARCHAR(50) NULL,
        queue_id VARCHAR(50) NULL,
        no_kartu VARCHAR(20) NOT NULL,
        nik VARCHAR(16) NULL,
        nama_pasien VARCHAR(150) NOT NULL,
        poli_kode VARCHAR(20) NOT NULL,
        poli_nama VARCHAR(100) NOT NULL,
        sistole INT DEFAULT 120,
        diastole INT DEFAULT 80,
        heart_rate INT DEFAULT 78,
        resp_rate INT DEFAULT 18,
        suhu VARCHAR(10) DEFAULT '36.5',
        berat_badan DECIMAL(5,2) NULL,
        tinggi_badan DECIMAL(5,2) NULL,
        kesadaran VARCHAR(10) DEFAULT '01',
        anamnesa TEXT NULL,
        diagnosa_kode VARCHAR(20) NOT NULL,
        diagnosa_nama VARCHAR(255) NOT NULL,
        terapi_obat TEXT NULL,
        status_pulang VARCHAR(80) NOT NULL,
        ppk_rujuk VARCHAR(20) NULL,
        nama_ppk_rujuk VARCHAR(200) NULL,
        poli_rujuk VARCHAR(20) NULL,
        tgl_rencana_rujuk VARCHAR(20) NULL,
        catatan_rujukan TEXT NULL,
        is_bridged TINYINT(1) NOT NULL DEFAULT 0,
        bridging_status VARCHAR(60) NOT NULL DEFAULT 'SAVED_MYSQL_PENDING_BRIDGING',
        bpjs_response JSON NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_pcare_nokunjungan (no_kunjungan),
        INDEX idx_pcare_nokartu (no_kartu),
        INDEX idx_pcare_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  },

  async getPcareVisits(): Promise<{
    success: boolean;
    source: 'MYSQL';
    visits: PcareVisitRecord[];
    error?: string;
  }> {
    try {
      const pool = getMySqlPool();
      await this.ensurePcareVisitsTable(pool);
      const [rows]: [any, any] = await pool.query(
        'SELECT * FROM pcare_visits ORDER BY created_at DESC LIMIT 100'
      );
      lastConnectionStatus.connected = true;
      lastConnectionStatus.error = undefined;

      return {
        success: true,
        source: 'MYSQL',
        visits: (rows || []).map((r: any) => ({
          id: r.id,
          noKunjungan: r.no_kunjungan || null,
          noRujukan: r.no_rujukan || null,
          queueId: r.queue_id || null,
          noKartu: r.no_kartu || '',
          nik: r.nik || null,
          namaPasien: r.nama_pasien || '',
          poliKode: r.poli_kode || '',
          poliNama: r.poli_nama || '',
          sistole: r.sistole ?? undefined,
          diastole: r.diastole ?? undefined,
          heartRate: r.heart_rate ?? undefined,
          respRate: r.resp_rate ?? undefined,
          suhu: r.suhu || undefined,
          beratBadan: r.berat_badan !== null && r.berat_badan !== undefined ? Number(r.berat_badan) : null,
          tinggiBadan: r.tinggi_badan !== null && r.tinggi_badan !== undefined ? Number(r.tinggi_badan) : null,
          kesadaran: r.kesadaran || '01',
          anamnesa: r.anamnesa || null,
          diagnosaKode: r.diagnosa_kode || '',
          diagnosaNama: r.diagnosa_nama || '',
          terapiObat: r.terapi_obat || null,
          statusPulang: r.status_pulang || '',
          ppkRujuk: r.ppk_rujuk || null,
          namaPpkRujuk: r.nama_ppk_rujuk || null,
          poliRujuk: r.poli_rujuk || null,
          tglRencanaRujuk: r.tgl_rencana_rujuk || null,
          catatanRujukan: r.catatan_rujukan || null,
          isBridged: r.is_bridged === 1 || r.is_bridged === true,
          bridgingStatus: r.bridging_status || 'SAVED_MYSQL_PENDING_BRIDGING',
          bpjsResponse: r.bpjs_response ? (typeof r.bpjs_response === 'string' ? JSON.parse(r.bpjs_response) : r.bpjs_response) : null,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        })),
      };
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
      return {
        success: false,
        source: 'MYSQL',
        visits: [],
        error: err?.message || 'Gagal membaca data kunjungan PCare',
      };
    }
  },

  async addPcareVisit(visit: PcareVisitRecord): Promise<{
    success: boolean;
    visit?: PcareVisitRecord;
    error?: string;
  }> {
    try {
      const pool = getMySqlPool();
      await this.ensurePcareVisitsTable(pool);
      await pool.query(
        `INSERT INTO pcare_visits (
          id, no_kunjungan, no_rujukan, queue_id, no_kartu, nik, nama_pasien,
          poli_kode, poli_nama, sistole, diastole, heart_rate, resp_rate, suhu,
          berat_badan, tinggi_badan, kesadaran, anamnesa, diagnosa_kode, diagnosa_nama,
          terapi_obat, status_pulang, ppk_rujuk, nama_ppk_rujuk, poli_rujuk,
          tgl_rencana_rujuk, catatan_rujukan, is_bridged, bridging_status, bpjs_response
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          no_kunjungan = VALUES(no_kunjungan),
          no_rujukan = VALUES(no_rujukan),
          is_bridged = VALUES(is_bridged),
          bridging_status = VALUES(bridging_status),
          bpjs_response = VALUES(bpjs_response)`,
        [
          visit.id,
          visit.noKunjungan || null,
          visit.noRujukan || null,
          visit.queueId || null,
          visit.noKartu,
          visit.nik || null,
          visit.namaPasien,
          visit.poliKode,
          visit.poliNama,
          visit.sistole ?? null,
          visit.diastole ?? null,
          visit.heartRate ?? null,
          visit.respRate ?? null,
          visit.suhu || null,
          visit.beratBadan ?? null,
          visit.tinggiBadan ?? null,
          visit.kesadaran || '01',
          visit.anamnesa || null,
          visit.diagnosaKode,
          visit.diagnosaNama,
          visit.terapiObat || null,
          visit.statusPulang,
          visit.ppkRujuk || null,
          visit.namaPpkRujuk || null,
          visit.poliRujuk || null,
          visit.tglRencanaRujuk || null,
          visit.catatanRujukan || null,
          visit.isBridged ? 1 : 0,
          visit.bridgingStatus,
          visit.bpjsResponse ? JSON.stringify(visit.bpjsResponse) : null,
        ]
      );
      lastConnectionStatus.connected = true;
      lastConnectionStatus.error = undefined;
      return { success: true, visit };
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
      return {
        success: false,
        error: err?.message || 'Gagal menyimpan kunjungan PCare',
      };
    }
  },

  async getPendingBpjsSyncData(): Promise<{
    success: boolean;
    pendingQueues: Array<QueueItem & { noHp?: string }>;
    pendingVisits: PcareVisitRecord[];
    error?: string;
  }> {
    try {
      const pool = getMySqlPool();
      await this.ensurePcareVisitsTable(pool);

      const [queueRows]: [any, any] = await pool.query(
        `SELECT q.*, p.no_hp AS patient_no_hp
         FROM queues q
         LEFT JOIN patients p ON p.id = q.patient_id
         WHERE q.is_synced_bpjs = 0 OR q.is_synced_bpjs IS NULL
         ORDER BY q.waktu_daftar ASC
         LIMIT 100`
      );

      const [visitRows]: [any, any] = await pool.query(
        `SELECT * FROM pcare_visits
         WHERE is_bridged = 0 OR is_bridged IS NULL
         ORDER BY created_at ASC
         LIMIT 100`
      );

      lastConnectionStatus.connected = true;
      lastConnectionStatus.error = undefined;

      const pendingQueues: Array<QueueItem & { noHp?: string }> = (queueRows || []).map((q: any) => ({
        id: q.id,
        nomorAntrean: q.nomor_antrean,
        prefix: q.prefix,
        nomorUrut: q.nomor_urut,
        tipePasien: q.tipe_pasien,
        poliKode: q.poli_kode,
        poliNama: q.poli_nama,
        dokterNama: q.dokter_nama || '',
        ruangNama: q.ruang_nama || '',
        patientId: q.patient_id,
        nik: q.nik,
        noBpjs: q.no_bpjs || '',
        namaPasien: q.nama_pasien,
        status: q.status,
        waktuDaftar: q.waktu_daftar ? new Date(q.waktu_daftar).toISOString() : new Date().toISOString(),
        waktuDipanggil: q.waktu_dipanggil ? new Date(q.waktu_dipanggil).toISOString() : undefined,
        waktuMulaiLayanan: q.waktu_mulai_layanan ? new Date(q.waktu_mulai_layanan).toISOString() : undefined,
        waktuSelesai: q.waktu_selesai ? new Date(q.waktu_selesai).toISOString() : undefined,
        estimasiWaktuTungguMenit: q.estimasi_waktu_tunggu_menit || 10,
        estimasiJamPanggil: q.estimasi_jam_panggil || '',
        bpjsTaskId: q.bpjs_task_id || 1,
        kodeBooking: q.kode_booking || '',
        keluhan: q.keluhan || '',
        isSyncedBpjs: q.is_synced_bpjs === 1,
        panggilanKe: q.panggilan_ke || 0,
        noHp: q.patient_no_hp || '',
      }));

      const pendingVisits: PcareVisitRecord[] = (visitRows || []).map((r: any) => ({
        id: r.id,
        noKunjungan: r.no_kunjungan || null,
        noRujukan: r.no_rujukan || null,
        queueId: r.queue_id || null,
        noKartu: r.no_kartu || '',
        nik: r.nik || null,
        namaPasien: r.nama_pasien || '',
        poliKode: r.poli_kode || '',
        poliNama: r.poli_nama || '',
        sistole: r.sistole ?? undefined,
        diastole: r.diastole ?? undefined,
        heartRate: r.heart_rate ?? undefined,
        respRate: r.resp_rate ?? undefined,
        suhu: r.suhu || undefined,
        beratBadan: r.berat_badan !== null && r.berat_badan !== undefined ? Number(r.berat_badan) : null,
        tinggiBadan: r.tinggi_badan !== null && r.tinggi_badan !== undefined ? Number(r.tinggi_badan) : null,
        kesadaran: r.kesadaran || '01',
        anamnesa: r.anamnesa || null,
        diagnosaKode: r.diagnosa_kode || '',
        diagnosaNama: r.diagnosa_nama || '',
        terapiObat: r.terapi_obat || null,
        statusPulang: r.status_pulang || '',
        ppkRujuk: r.ppk_rujuk || null,
        namaPpkRujuk: r.nama_ppk_rujuk || null,
        poliRujuk: r.poli_rujuk || null,
        tglRencanaRujuk: r.tgl_rencana_rujuk || null,
        catatanRujukan: r.catatan_rujukan || null,
        isBridged: r.is_bridged === 1 || r.is_bridged === true,
        bridgingStatus: r.bridging_status || 'PENDING_BRIDGING_MYSQL',
        bpjsResponse: r.bpjs_response ? (typeof r.bpjs_response === 'string' ? JSON.parse(r.bpjs_response) : r.bpjs_response) : null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));

      return {
        success: true,
        pendingQueues,
        pendingVisits,
      };
    } catch (err: any) {
      lastConnectionStatus.connected = false;
      lastConnectionStatus.error = err?.message;
      return {
        success: false,
        pendingQueues: [],
        pendingVisits: [],
        error: err?.message || 'Gagal membaca antrean & kunjungan tertunda',
      };
    }
  },

  async markPcareVisitBridged(
    id: string,
    updates: {
      noKunjungan?: string | null;
      noRujukan?: string | null;
      bridgingStatus?: string;
      bpjsResponse?: any;
    }
  ): Promise<boolean> {
    try {
      const pool = getMySqlPool();
      await this.ensurePcareVisitsTable(pool);
      await pool.query(
        `UPDATE pcare_visits
         SET no_kunjungan = COALESCE(?, no_kunjungan),
             no_rujukan = COALESCE(?, no_rujukan),
             is_bridged = 1,
             bridging_status = ?,
             bpjs_response = ?
         WHERE id = ?`,
        [
          updates.noKunjungan || null,
          updates.noRujukan || null,
          updates.bridgingStatus || 'BRIDGED_BPJS_OK',
          updates.bpjsResponse ? JSON.stringify(updates.bpjsResponse) : null,
          id,
        ]
      );
      lastConnectionStatus.connected = true;
      return true;
    } catch {
      return false;
    }
  },

  getSchemaSql(): string {
    const schemaPath = path.join(process.cwd(), 'data', 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      return fs.readFileSync(schemaPath, 'utf8');
    }
    return '-- Schema file not found';
  },

  getProceduresSql(): string {
    const procPath = path.join(process.cwd(), 'data', 'procedures.sql');
    if (fs.existsSync(procPath)) {
      return fs.readFileSync(procPath, 'utf8');
    }
    return '-- Stored procedures not found';
  },

  async exportTableSql(tableName: string): Promise<string> {
    const ALLOWED_EXPORT_TABLES = new Set([
      'queues',
      'patients',
      'poliklinik',
      'security_logs',
      'bridging_logs',
      'pcare_visits',
      'rs_rujukan',
    ]);
    if (!ALLOWED_EXPORT_TABLES.has(tableName)) {
      throw new Error('Nama tabel tidak diizinkan untuk ekspor.');
    }

    try {
      const pool = getMySqlPool();
      const [rows]: [any, any] = await pool.query(`SELECT * FROM ${mysql.escapeId(tableName)}`);
      const timestamp = new Date().toISOString();
      let sql = `-- ========================================================\n-- DUMP TABEL: \`${tableName}\`\n-- Dibuat pada: ${timestamp}\n-- ========================================================\n\n`;

      if (rows && rows.length > 0) {
        sql += `LOCK TABLES ${mysql.escapeId(tableName)} WRITE;\n`;
        for (const row of rows as Array<Record<string, any>>) {
          const keys = Object.keys(row).map((k) => mysql.escapeId(k)).join(', ');
          const values = Object.values(row).map((v) => mysql.escape(v as any)).join(', ');
          sql += `INSERT INTO ${mysql.escapeId(tableName)} (${keys}) VALUES (${values});\n`;
        }
        sql += `UNLOCK TABLES;\n`;
      }
      return sql;
    } catch {
      throw new Error('Gagal mengekspor data tabel.');
    }
  },
};
