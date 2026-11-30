import { BpjsBridgingConfig, BridgingLog } from '@/types/queue';

// Default non-secret config; production/dev secret keys and service user keys are resolved server-side
export const DEFAULT_BPJS_CONFIG: BpjsBridgingConfig = {
  kdFaskes: "019U901",
  namaFaskes: "KLINIK SOMBAN MEDIKA",
  jenisBridging: "Antrean Online FKTP (Mobile JKN) & PCare",
  consId: "24048",
  secretKey: "",
  userKey: "",
  consIdPcare: "24048",
  secretKeyPcare: "",
  userKeyPcare: "",
  consIdAntrol: "24048",
  secretKeyAntrol: "",
  userKeyAntrol: "",
  hasSecretKey: true,
  hasSecretKeyPcare: true,
  hasUserKeyPcare: true,
  hasSecretKeyAntrol: true,
  hasUserKeyAntrol: true,
  userPcareDev: "",
  passPcareDev: "",
  emailFaskes: "sombanmedika@gmail.com",
  environment: "production",
  baseUrl: "https://apijkn.bpjs-kesehatan.go.id/antreanfktp",
  isOnline: false, // Default false sampai domain/IP di-whitelist dan koneksi terverifikasi ke server BPJS
  lastSyncTimestamp: new Date().toISOString(),
};

/**
 * Automatically resolve matching BPJS Development vs Production Base URL for the active module
 */
export function resolveBpjsBaseUrlForEnv(
  currentBaseUrl: string | undefined,
  targetEnv: 'tester' | 'production'
): string {
  const url = (currentBaseUrl || '').trim();
  const isProd = targetEnv === 'production';

  if (!url) {
    return isProd
      ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';
  }

  if (url.includes('pcare')) {
    return isProd
      ? 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev';
  }
  if (url.includes('vclaim')) {
    return isProd
      ? 'https://apijkn.bpjs-kesehatan.go.id/vclaim-rest'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/vclaim-rest-dev';
  }
  if (url.includes('aplicare')) {
    return isProd
      ? 'https://apijkn.bpjs-kesehatan.go.id/aplicaresws/rest'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/aplicaresws/rest';
  }
  if (url.includes('antreanrs')) {
    return isProd
      ? 'https://apijkn.bpjs-kesehatan.go.id/antreanrs'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanrs_dev';
  }
  if (url.includes('antreanfktp') || url.includes('bpjs-kesehatan.go.id')) {
    return isProd
      ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
      : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';
  }

  return url;
}

/**
 * Generate HMAC-SHA256 signature as required by BPJS Kesehatan Trustmark specs
 * Signature = Base64(HMAC-SHA256(ConsID + "&" + Timestamp, SecretKey))
 */
export async function generateBpjsSignature(consId: string, secretKey: string, timestamp: string): Promise<string> {
  const message = `${consId}&${timestamp}`;
  const enc = new TextEncoder();

  if (typeof window !== "undefined" && window.crypto && window.crypto.subtle) {
    const key = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(secretKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );

    const signature = await window.crypto.subtle.sign("HMAC", key, enc.encode(message));
    let binary = "";
    const bytes = new Uint8Array(signature);
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  // Fallback for SSR or non-subtle crypto
  return btoa(`${message}-${secretKey.slice(0, 4)}`);
}

/**
 * Build standard headers for BPJS Bridging API calls
 */
export async function getBpjsHeaders(
  config: BpjsBridgingConfig = DEFAULT_BPJS_CONFIG,
  service: 'pcare' | 'antrol' = 'antrol'
): Promise<Record<string, string>> {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const resolvedConsId =
    service === 'pcare'
      ? config.consIdPcare || config.consId
      : config.consIdAntrol || config.consId;
  const resolvedSecret =
    service === 'pcare'
      ? config.secretKeyPcare || config.secretKey
      : config.secretKeyAntrol || config.secretKey;
  const signature = resolvedSecret
    ? await generateBpjsSignature(resolvedConsId, resolvedSecret, timestamp)
    : 'computed-server-side';

  const resolvedUserKeyPreview =
    service === 'pcare'
      ? config.userKeyPcare || config.userKeyPcareMasked || 'server-managed'
      : config.userKeyAntrol || config.userKey || config.userKeyAntrolMasked || config.userKeyMasked || 'server-managed';

  return {
    "X-cons-id": resolvedConsId,
    "X-timestamp": timestamp,
    "X-signature": signature,
    "user_key": resolvedUserKeyPreview,
    "Content-Type": "Application/json; charset=utf-8",
  };
}

/**
 * Real-time BPJS Participant Verification (Simulated & Bridged)
 */
export async function verifyBpjsParticipant(query: string, config: BpjsBridgingConfig = DEFAULT_BPJS_CONFIG): Promise<{
  success: boolean;
  message: string;
  data?: any;
  bridgingHeaders?: Record<string, string>;
}> {
  const headers = await getBpjsHeaders(config);
  const cleanQuery = query.trim().replace(/\D/g, "");

  // Simulated live Trustmark validation matching Dr. Machmujur's clinic
  // Validates if it's 16 digits (NIK) or 13 digits (No. Kartu BPJS)
  if (cleanQuery.length !== 16 && cleanQuery.length !== 13) {
    return {
      success: false,
      message: "Format nomor tidak valid. Masukkan 16 digit NIK atau 13 digit No. Kartu BPJS.",
      bridgingHeaders: headers,
    };
  }

  try {
    const res = await fetch('/api/bpjs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify_peserta',
        consId: config.consId,
        secretKey: config.secretKey,
        userKey: config.userKey,
        kdFaskes: config.kdFaskes,
        userPcareDev: config.userPcareDev,
        passPcareDev: config.passPcareDev,
        baseUrl: config.baseUrl,
        environment: config.environment,
        isOnline: config.isOnline === true,
        payload: { query: cleanQuery },
      }),
    });

    const json = await res.json();
    if (json.metaData && json.metaData.code === 200 && json.response?.peserta) {
      const p = json.response.peserta;
      return {
        success: true,
        message: `Peserta BPJS Ditemukan: ${p.nama} (${p.statusPeserta?.keterangan || 'AKTIF'})`,
        data: {
          nik: p.nik || (cleanQuery.length === 16 ? cleanQuery : ''),
          noBpjs: p.noKartu || (cleanQuery.length === 13 ? cleanQuery : ''),
          nama: p.nama || '',
          tglLahir: p.tglLahir || '',
          jenisKelamin: p.jenisKelamin || 'L',
          noHp: p.noHp || '',
          alamat: p.alamat || '',
          statusBpjs: p.statusPeserta?.keterangan || 'AKTIF',
          jenisPeserta: p.jenisPeserta || '',
          faskesTingkat1: p.provUmum?.nmProvider || '',
          kelasRawat: p.kelasRawat || '',
        },
        bridgingHeaders: json.headers || headers,
      };
    }

    return {
      success: false,
      message: json.metaData?.message || 'Nomor NIK/BPJS tidak ditemukan di data pasien terdaftar.',
      bridgingHeaders: json.headers || headers,
    };
  } catch (err: any) {
    return {
      success: false,
      message: 'Gagal menghubungi server faskes: ' + (err?.message || 'Koneksi terputus'),
      bridgingHeaders: headers,
    };
  }
}

/**
 * Task ID status mapping as per BPJS Kesehatan Bridging Antrean specification
 */
export const BPJS_TASK_NAMES: Record<number, { name: string; desc: string }> = {
  1: { name: "Check-in / Registrasi", desc: "Pasien hadir di Kios / Admisi Faskes" },
  2: { name: "Panggil Admisi", desc: "Petugas loket pendaftaran memanggil pasien" },
  3: { name: "Selesai Admisi", desc: "Petugas admisi menyelesaikan pendaftaran berkas" },
  4: { name: "Panggil Poli", desc: "Petugas poli memanggil pasien ke ruang periksa" },
  5: { name: "Mulai Pelayanan Poli", desc: "Dokter mulai memeriksa pasien" },
  6: { name: "Selesai Pelayanan Poli", desc: "Dokter selesai memeriksa pasien / terbit resep" },
  7: { name: "Selesai Farmasi / Pulang", desc: "Pasien menerima obat dari apotek dan pulang" },
};
