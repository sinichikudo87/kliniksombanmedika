import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getMySqlPool, mySqlDb } from '@/lib/mysql-db';
import { decryptBpjsResponse } from '@/lib/bpjs-crypto';
import {
  resolveBpjsServiceCredentials,
  maskSecretValue,
  BpjsServiceType,
} from '@/lib/bpjs-server-config';
import {
  BpjsUrlValidationError,
  checkRateLimit,
  getAuthenticatedUser,
  getClientIp,
  requireStaffSession,
  sanitizeErrorForClient,
  validateBpjsOutboundUrl,
  verifySameOriginCsrf,
} from '@/lib/server-auth';

let cachedOutboundIp: { ip: string; fetchedAt: number } | null = null;

async function detectServerOutboundIp(): Promise<string | null> {
  const now = Date.now();
  if (cachedOutboundIp && now - cachedOutboundIp.fetchedAt < 10 * 60 * 1000) {
    return cachedOutboundIp.ip;
  }
  try {
    const res = await fetch('https://api.ipify.org?format=json', {
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    const ip = typeof json?.ip === 'string' ? json.ip.trim() : '';
    if (ip) {
      cachedOutboundIp = { ip, fetchedAt: now };
      return ip;
    }
  } catch {
    // Ignore outbound IP lookup failures
  }
  return null;
}

function getTodayWibYYYYMMDD(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

function getTodayWibDDMMYYYY(): string {
  const [y, m, d] = getTodayWibYYYYMMDD().split('-');
  return `${d}-${m}-${y}`;
}

function toDDMMYYYY(dateStr?: string | null): string {
  if (!dateStr) return getTodayWibDDMMYYYY();
  const trimmed = String(dateStr).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-');
    return `${d}-${m}-${y}`;
  }
  if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
    return trimmed;
  }
  return getTodayWibDDMMYYYY();
}

function mapPoliToBpjsCode(poliKode?: string | null): string {
  const code = String(poliKode || 'UMU').trim().toUpperCase();
  if (/^\d{3}$/.test(code)) return code;
  if (code === 'UMU' || code === 'A') return '001';
  if (code === 'GIG' || code === 'B') return '002';
  if (code === 'KIA' || code === 'C') return '003';
  if (code === 'UGD' || code === 'IGD') return '005';
  return '001';
}

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOriginCsrf(req)) {
      return NextResponse.json(
        { metaData: { code: 403, message: 'Permintaan lintas origin ditolak oleh kebijakan keamanan.' } },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const {
      action,
      consId,
      secretKey,
      userKey,
      consIdPcare,
      secretKeyPcare,
      userKeyPcare,
      consIdAntrol,
      secretKeyAntrol,
      userKeyAntrol,
      kdFaskes,
      payload,
    } = body;

    const staffOnlyActions = new Set([
      'generate_headers',
      'ping',
      'pcare_pendaftaran',
      'pcare_kunjungan',
      'pcare_rujukan',
      'antrean_updatewaktu',
      'antrean_batal',
      'pending_status',
      'sync_pending_bpjs',
    ]);

    const kioskAllowedActions = new Set(['verify_peserta', 'antrean_add']);
    if (!action || (!staffOnlyActions.has(action) && !kioskAllowedActions.has(action))) {
      return NextResponse.json(
        { metaData: { code: 400, message: 'Aksi bridging tidak dikenali atau tidak diizinkan.' } },
        { status: 400 }
      );
    }

    let sessionUser = null;
    if (staffOnlyActions.has(action)) {
      const auth = await requireStaffSession(req);
      if (!auth.ok) return auth.response;
      sessionUser = auth.user;
    } else {
      sessionUser = await getAuthenticatedUser(req);
    }

    let dbCfg: any = null;
    try {
      const pool = getMySqlPool();
      const [cfgRows]: [any, any] = await pool.query('SELECT * FROM faskes_config LIMIT 1');
      if (cfgRows && cfgRows.length > 0) {
        dbCfg = cfgRows[0];
      }
    } catch {
      dbCfg = null;
    }

    // Untrusted/unauthenticated kiosk callers cannot inject credentials, environment, or target URLs
    const overrides = sessionUser
      ? {
          consId,
          secretKey,
          userKey,
          consIdPcare,
          secretKeyPcare,
          userKeyPcare,
          consIdAntrol,
          secretKeyAntrol,
          userKeyAntrol,
          userPcareDev: body.userPcareDev,
          passPcareDev: body.passPcareDev,
          kdFaskes,
        }
      : {};

    const buildServiceContext = (service: BpjsServiceType, envHint?: string) => {
      const creds = resolveBpjsServiceCredentials({
        dbCfg,
        overrides,
        environment: envHint || (sessionUser ? body.environment : undefined),
        service,
      });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signatureData = `${creds.consId}&${timestamp}`;
      const signature = creds.secretKey
        ? crypto.createHmac('sha256', creds.secretKey).update(signatureData).digest('base64')
        : '';

      const outboundHeaders: Record<string, string> = {
        'X-cons-id': creds.consId,
        'X-timestamp': timestamp,
        'X-signature': signature,
        'user_key': creds.userKey,
        'Content-Type': 'Application/json; charset=utf-8',
      };

      if (service === 'pcare' && creds.userPcare && creds.passPcare) {
        const basicToken = Buffer.from(`${creds.userPcare}:${creds.passPcare}:095`).toString('base64');
        outboundHeaders['X-Authorization'] = `Basic ${basicToken}`;
      }

      const safeHeaders: Record<string, string> = {
        'X-cons-id': creds.consId,
        'X-timestamp': timestamp,
        'X-signature': signature,
        'user_key': maskSecretValue(creds.userKey) || '-',
        'Content-Type': 'Application/json; charset=utf-8',
      };
      if (outboundHeaders['X-Authorization']) {
        safeHeaders['X-Authorization'] = 'Basic ••••••••';
      }

      return {
        ...creds,
        timestamp,
        signature,
        outboundHeaders,
        safeHeaders,
      };
    };

    const defaultAntrolCtx = buildServiceContext('antrol');
    const actualKdFaskes = defaultAntrolCtx.kdFaskes;
    const actualNamaFaskes = defaultAntrolCtx.namaFaskes;
    const headers = defaultAntrolCtx.safeHeaders;
    const timestamp = defaultAntrolCtx.timestamp;

    const persistBpjsOnlineStatus = async (online: boolean) => {
      try {
        const pool = getMySqlPool();
        await pool.query('UPDATE faskes_config SET is_online = ? WHERE id = ?', [online ? 1 : 0, 'cfg-default']);
      } catch {
        // Ignore if MySQL is not running in preview sandbox
      }
    };

    if (action === 'generate_headers') {
      const targetService: BpjsServiceType = body.service === 'pcare' ? 'pcare' : 'antrol';
      const ctx = buildServiceContext(targetService);
      return NextResponse.json({
        metaData: { code: 200, message: `Header HMAC-SHA256 (${targetService.toUpperCase()}) berhasil dibuat` },
        headers: ctx.safeHeaders,
        response: {
          service: targetService,
          environment: ctx.environment,
          consId: ctx.consId,
          userKeyMasked: maskSecretValue(ctx.userKey),
        },
      });
    }

    if (action === 'ping') {
      const resolvedEnv = body.environment || dbCfg?.environment || 'production';
      const fallbackPingUrl =
        resolvedEnv === 'production'
          ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
          : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';

      let targetBaseUrl: string;
      try {
        targetBaseUrl = validateBpjsOutboundUrl(body.baseUrl || dbCfg?.base_url, fallbackPingUrl);
      } catch (urlErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 400,
              message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL BPJS tidak valid.',
            },
          },
          { status: 400 }
        );
      }

      const todayWib = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

      // Determine module & official candidate endpoints
      let moduleName = 'Antrean Online FKTP (Mobile JKN)';
      let candidateEndpoints = [`/ref/poli/tanggal/${todayWib}`, '/ref/poli'];
      if (targetBaseUrl.includes('pcare')) {
        moduleName = 'PCare (Primary Care)';
        candidateEndpoints = ['/poli/fktp/0/5', '/diagnosa/A00/0/5'];
      } else if (targetBaseUrl.includes('vclaim')) {
        moduleName = 'VClaim (Virtual Claim RS)';
        candidateEndpoints = ['/referensi/poli/UMU', '/referensi/propinsi'];
      } else if (targetBaseUrl.includes('aplicaresws') || targetBaseUrl.includes('aplicare')) {
        moduleName = 'Aplicare (Ketersediaan Kamar)';
        candidateEndpoints = ['/ref/kelas'];
      } else if (targetBaseUrl.includes('antreanrs')) {
        moduleName = 'Antrean Online RS';
        candidateEndpoints = ['/ref/poli'];
      }

      const isDev = resolvedEnv === 'tester' || targetBaseUrl.includes('dev');
      const envModeText = isDev ? 'Development / Tester (Trustmark Dev)' : 'Production (BPJS Live)';
      const envType = isDev ? 'development' : 'production';
      const pingService: BpjsServiceType = targetBaseUrl.includes('pcare') ? 'pcare' : 'antrol';
      const pingCtx = buildServiceContext(pingService, isDev ? 'tester' : 'production');
      const requestHeaders = pingCtx.outboundHeaders;

      let lastTestedUrl = `${targetBaseUrl}${candidateEndpoints[0]}`;
      let lastHttpStatus = 0;
      let lastBpjsData: any = null;
      let lastNetworkError = '';

      for (const endpoint of candidateEndpoints) {
        const pingUrl = `${targetBaseUrl}${endpoint}`;
        lastTestedUrl = pingUrl;

        try {
          const bpjsRes = await fetch(pingUrl, {
            method: 'GET',
            headers: requestHeaders,
            signal: AbortSignal.timeout(12000),
          });

          lastHttpStatus = bpjsRes.status;
          const rawText = await bpjsRes.text().catch(() => '');
          let bpjsData: any = null;
          try {
            bpjsData = rawText ? JSON.parse(rawText) : null;
          } catch {
            bpjsData = rawText ? { rawText: rawText.slice(0, 400) } : null;
          }
          lastBpjsData = bpjsData;

          const metaObj = bpjsData?.metadata || bpjsData?.metaData;
          const metaCodeNum = metaObj?.code !== undefined ? Number(metaObj.code) : NaN;
          const isValidBpjsGatewayResponse =
            (bpjsRes.ok && (Number.isNaN(metaCodeNum) || metaCodeNum < 400)) ||
            metaCodeNum === 200 ||
            metaCodeNum === 201;

          if (isValidBpjsGatewayResponse) {
            await persistBpjsOnlineStatus(true);
            const decryptedPingBody = decryptBpjsResponse(
              bpjsData?.response,
              pingCtx.consId,
              pingCtx.secretKey,
              pingCtx.timestamp
            );

            const bpjsMeta = {
              code: 200,
              message:
                metaObj?.message && metaCodeNum === 200
                  ? `${metaObj.message} — Koneksi ke ${moduleName} (${isDev ? 'Development' : 'Production'}) Berhasil Terhubung`
                  : `Koneksi ke ${moduleName} (${isDev ? 'Development' : 'Production'}) Berhasil Terhubung`,
              bpjsMetaCode: Number.isNaN(metaCodeNum) ? bpjsRes.status : metaCodeNum,
            };

            const resPayload = {
              faskes: actualNamaFaskes,
              kdFaskes: actualKdFaskes,
              service: pingService,
              module: moduleName,
              consId: pingCtx.consId,
              userKeyMasked: maskSecretValue(pingCtx.userKey),
              timestamp: pingCtx.timestamp,
              signature: pingCtx.signature,
              baseUrl: targetBaseUrl,
              endpointTested: pingUrl,
              httpStatus: bpjsRes.status,
              environment: envType,
              mode: envModeText,
              status: 'ACTIVE_BRIDGED',
              isConnected: true,
              isWhitelisted: true,
              bpjsResponse: decryptedPingBody ?? bpjsData,
            };

            return NextResponse.json({
              response: resPayload,
              metadata: bpjsMeta,
              metaData: bpjsMeta,
              headers: pingCtx.safeHeaders,
            });
          }

          // If endpoint returned 404, try next candidate endpoint before reporting failure
          if (bpjsRes.status !== 404) {
            break;
          }
        } catch (err: any) {
          const causeCode = err?.cause?.code ? ` (${err.cause.code})` : '';
          lastNetworkError = `${err?.name || 'NetworkError'}: ${err?.message || 'Gagal menghubungi server BPJS'}${causeCode}`;
          if (
            err?.name === 'TimeoutError' ||
            err?.name === 'AbortError' ||
            err?.cause?.code === 'ECONNREFUSED' ||
            err?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT'
          ) {
            break;
          }
        }
      }

      await persistBpjsOnlineStatus(false);

      const bpjsErrObj = lastBpjsData?.metadata || lastBpjsData?.metaData;
      const bpjsCodeNum = bpjsErrObj?.code !== undefined ? Number(bpjsErrObj.code) : NaN;
      const bpjsErrMsg =
        bpjsErrObj?.message ||
        lastBpjsData?.message ||
        lastBpjsData?.rawText ||
        '';
      const isGatewayReached = lastHttpStatus > 0;
      const effectiveErrorCode =
        !Number.isNaN(bpjsCodeNum) && bpjsCodeNum >= 400
          ? bpjsCodeNum
          : lastHttpStatus >= 400
          ? lastHttpStatus
          : isGatewayReached
          ? 401
          : 503;

      let serverOutboundIp: string | null = null;
      let diagnosticMessage = '';
      if (isGatewayReached) {
        if (bpjsErrMsg.toLowerCase().includes('not registered for this service') || effectiveErrorCode === 401) {
          diagnosticMessage = `IP server sudah tembus ke gateway BPJS (HTTP ${lastHttpStatus}), namun Cons ID (${pingCtx.consId}) & User Key belum terdaftar/aktif untuk layanan "${moduleName}" mode ${envModeText} (BPJS: "${bpjsErrMsg || 'Unauthorized'}"). Di BPJS Trustmark, User Key berbeda antara PCare vs Antrean FKTP dan antara Development vs Production — silakan gunakan User Key & Cons ID khusus ${moduleName} ${isDev ? 'Development' : 'Production'}.`;
        } else {
          diagnosticMessage = `Server BPJS (${lastTestedUrl}) merespons HTTP ${lastHttpStatus} (Kode BPJS ${effectiveErrorCode})${bpjsErrMsg ? `: ${bpjsErrMsg}` : ''}. Periksa Cons ID, Secret Key, User Key, atau header otorisasi.`;
        }
      } else {
        serverOutboundIp = await detectServerOutboundIp();
        const ipInfo = serverOutboundIp ? ` (IP Outbound Server saat ini: ${serverOutboundIp})` : '';
        diagnosticMessage = `Koneksi ke ${lastTestedUrl} timeout (${lastNetworkError || 'TCP Timeout'})${ipInfo}. Whitelist DOMAIN di BPJS hanya untuk jalur masuk (Mobile JKN -> WS FKTP klinik). Untuk jalur keluar ke apijkn.bpjs-kesehatan.go.id, firewall BPJS hanya membuka akses berdasarkan IP Publik IPv4 Server Indonesia yang sudah di-whitelist — bukan nama domain, bukan IP pratinjau Cloud Run, dan umumnya memblokir VPS ber-IP luar negeri.`;
      }

      const bpjsMeta = {
        code: effectiveErrorCode,
        message: diagnosticMessage,
      };

      const resPayload = {
        faskes: actualNamaFaskes,
        kdFaskes: actualKdFaskes,
        module: moduleName,
        consId: pingCtx.consId,
        baseUrl: targetBaseUrl,
        endpointTested: lastTestedUrl,
        httpStatus: lastHttpStatus || 503,
        bpjsMetaCode: !Number.isNaN(bpjsCodeNum) ? bpjsCodeNum : undefined,
        networkError: lastNetworkError || undefined,
        serverOutboundIp: serverOutboundIp || undefined,
        bpjsRawResponse: lastBpjsData || undefined,
        environment: envType,
        mode: envModeText,
        status: 'DISCONNECTED',
        isConnected: false,
        isWhitelisted: isGatewayReached,
      };

      return NextResponse.json({
        response: resPayload,
        metadata: bpjsMeta,
        metaData: bpjsMeta,
        headers: pingCtx.safeHeaders,
      });
    }

    if (action === 'verify_peserta') {
      if (!sessionUser) {
        const clientIp = getClientIp(req);
        if (!checkRateLimit(`kiosk_verify:${clientIp}`, 20, 60 * 1000)) {
          return NextResponse.json(
            {
              metaData: {
                code: 429,
                message: 'Terlalu banyak permintaan pengecekan peserta. Silakan tunggu sebentar.',
              },
              response: null,
            },
            { status: 429 }
          );
        }
      }

      const { query } = payload || {};
      const cleanQuery = String(query || '').trim().replace(/\D/g, '');
      const isOnline = sessionUser ? body.isOnline === true : Boolean(dbCfg?.is_online) && body.isOnline === true;
      const pcareCtx = buildServiceContext('pcare');
      const fallbackPcareBase =
        pcareCtx.environment === 'production'
          ? 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest'
          : 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev';

      let pcareBase: string;
      try {
        const requestedBase =
          sessionUser && body.baseUrl && String(body.baseUrl).includes('pcare')
            ? body.baseUrl
            : undefined;
        pcareBase = validateBpjsOutboundUrl(requestedBase, fallbackPcareBase);
      } catch (urlErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 400,
              message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL PCare tidak valid.',
            },
            response: null,
          },
          { status: 400 }
        );
      }

      if (cleanQuery.length !== 13 && cleanQuery.length !== 16) {
        return NextResponse.json(
          {
            metaData: { code: 400, message: 'Masukkan 16 digit NIK atau 13 digit No. Kartu BPJS yang valid.' },
            response: null,
            headers: pcareCtx.safeHeaders,
          },
          { status: 400 }
        );
      }

      // 1. Jika Bridging BPJS aktif (isOnline === true), tarik langsung dari Web Service PCare BPJS
      if (isOnline) {
        const candidatePaths =
          cleanQuery.length === 16
            ? [`/peserta/nik/${cleanQuery}`]
            : [`/peserta/${cleanQuery}`, `/peserta/noka/${cleanQuery}`];

        for (const endpointPath of candidatePaths) {
          const startTime = Date.now();
          try {
            const bpjsRes = await fetch(`${pcareBase}${endpointPath}`, {
              method: 'GET',
              headers: pcareCtx.outboundHeaders,
              signal: AbortSignal.timeout(8000),
            });
            const bpjsData = await bpjsRes.json().catch(() => null);
            const decryptedPeserta = bpjsData?.response
              ? decryptBpjsResponse(bpjsData.response, pcareCtx.consId, pcareCtx.secretKey, pcareCtx.timestamp)
              : null;

            await mySqlDb.addBridgingLog({
              id: `br-peserta-${Date.now()}`,
              timestamp: new Date().toISOString(),
              endpoint: endpointPath,
              method: 'GET',
              requestHeader: pcareCtx.safeHeaders,
              requestPayload: { query: cleanQuery },
              responseStatus: bpjsRes.status,
              responsePayload: decryptedPeserta ? { ...bpjsData, response: decryptedPeserta } : (bpjsData || {}),
              durationMs: Date.now() - startTime,
            });

            if (bpjsRes.ok && decryptedPeserta) {
              await persistBpjsOnlineStatus(true);
              const pesertaData = decryptedPeserta.peserta || decryptedPeserta;
              return NextResponse.json({
                metaData: bpjsData.metaData || bpjsData.metadata || { code: 200, message: 'Peserta BPJS Ditemukan (API BPJS)' },
                source: 'BPJS_BRIDGING_API',
                response: { peserta: pesertaData },
                headers: pcareCtx.safeHeaders,
              });
            }

            if (bpjsRes.status !== 404) {
              break;
            }
          } catch {
            // Lanjutkan fallback path atau cek basis data MySQL
            break;
          }
        }
      }

      // 2. Query langsung ke tabel patients di MySQL
      try {
        const pool = getMySqlPool();
        const [rows]: [any, any] = await pool.query(
          'SELECT * FROM patients WHERE nik = ? OR no_bpjs = ? LIMIT 1',
          [cleanQuery, cleanQuery]
        );

        if (rows && rows.length > 0) {
          const p = rows[0];
          return NextResponse.json({
            metaData: { code: 200, message: 'Peserta Ditemukan di Data Terdaftar Faskes' },
            source: 'MYSQL',
            response: {
              peserta: {
                nik: p.nik,
                noKartu: p.no_bpjs,
                nama: p.nama,
                tglLahir: sessionUser ? p.tgl_lahir : '',
                jenisKelamin: p.jenis_kelamin,
                noHp: sessionUser ? p.no_hp : '',
                alamat: sessionUser ? p.alamat : '',
                statusPeserta: { keterangan: p.status_bpjs || 'AKTIF' },
                provUmum: { kdProvider: actualKdFaskes, nmProvider: p.faskes_tingkat_1 || actualNamaFaskes },
                jenisPeserta: p.jenis_peserta,
                kelasRawat: p.kelas_rawat,
              },
            },
            headers,
          });
        }
      } catch (dbErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 500,
              message: sanitizeErrorForClient(dbErr, 'Gagal memeriksa data peserta pada basis data faskes'),
            },
            response: null,
            headers,
          },
          { status: 500 }
        );
      }

      // 3. Jika nomor NIK/BPJS belum terdaftar
      return NextResponse.json(
        {
          metaData: {
            code: 404,
            message: `Nomor NIK/BPJS ${cleanQuery} belum terdaftar di data faskes${isOnline ? ' maupun server PCare BPJS' : ''}.`,
          },
          response: null,
          headers,
        },
        { status: 404 }
      );
    }

    if (action === 'pcare_pendaftaran') {
      const isOnline = body.isOnline === true;
      const pcareCtx = buildServiceContext('pcare');
      const fallbackPcareBase =
        pcareCtx.environment === 'production'
          ? 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest'
          : 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev';
      let pcareBase: string;
      try {
        const requestedBase = body.baseUrl && String(body.baseUrl).includes('pcare') ? body.baseUrl : undefined;
        pcareBase = validateBpjsOutboundUrl(requestedBase, fallbackPcareBase);
      } catch (urlErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 400,
              message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL PCare tidak valid.',
            },
          },
          { status: 400 }
        );
      }

      let isBridged = false;
      let bpjsResponse: any = null;
      let responseStatus = isOnline ? 503 : 202;

      if (isOnline) {
        const rawPendaftaran = payload || {};
        const bpjsPendaftaranPayload = {
          kdProviderPeserta: rawPendaftaran.kdProviderPeserta || actualKdFaskes,
          tglDaftar: toDDMMYYYY(rawPendaftaran.tglDaftar),
          noKartu: rawPendaftaran.noKartu || '',
          kdPoli: mapPoliToBpjsCode(rawPendaftaran.kdPoli),
          keluhan: rawPendaftaran.keluhan || null,
          kunjSakit: rawPendaftaran.kunjSakit !== false,
          sistole: Number(rawPendaftaran.sistole) || 0,
          diastole: Number(rawPendaftaran.diastole) || 0,
          beratBadan: Number(rawPendaftaran.beratBadan) || 0,
          tinggiBadan: Number(rawPendaftaran.tinggiBadan) || 0,
          respRate: Number(rawPendaftaran.respRate) || 0,
          lingkarPerut: Number(rawPendaftaran.lingkarPerut) || 0,
          heartRate: Number(rawPendaftaran.heartRate) || 0,
          rujukBalik: Number(rawPendaftaran.rujukBalik) || 0,
          kdTkp: rawPendaftaran.kdTkp || '10',
        };
        const startTime = Date.now();
        try {
          const bpjsRes = await fetch(`${pcareBase}/pendaftaran`, {
            method: 'POST',
            headers: pcareCtx.outboundHeaders,
            body: JSON.stringify(bpjsPendaftaranPayload),
            signal: AbortSignal.timeout(8000),
          });
          responseStatus = bpjsRes.status;
          const rawJson = await bpjsRes.json().catch(() => null);
          bpjsResponse = rawJson?.response
            ? { ...rawJson, response: decryptBpjsResponse(rawJson.response, pcareCtx.consId, pcareCtx.secretKey, pcareCtx.timestamp) }
            : rawJson;
          isBridged = bpjsRes.ok;
          if (isBridged) {
            await persistBpjsOnlineStatus(true);
          }
          await mySqlDb.addBridgingLog({
            id: `br-pcare-reg-${Date.now()}`,
            timestamp: new Date().toISOString(),
            endpoint: '/pendaftaran',
            method: 'POST',
            requestHeader: pcareCtx.safeHeaders,
            requestPayload: bpjsPendaftaranPayload,
            responseStatus: bpjsRes.status,
            responsePayload: bpjsResponse || {},
            durationMs: Date.now() - startTime,
          });
        } catch (err: any) {
          bpjsResponse = { error: err?.message || 'Timeout menghubungi API PCare BPJS' };
          await mySqlDb.addBridgingLog({
            id: `br-pcare-reg-${Date.now()}`,
            timestamp: new Date().toISOString(),
            endpoint: '/pendaftaran',
            method: 'POST',
            requestHeader: pcareCtx.safeHeaders,
            requestPayload: bpjsPendaftaranPayload,
            responseStatus: 503,
            responsePayload: bpjsResponse,
            durationMs: Date.now() - startTime,
          });
        }
      }

      return NextResponse.json({
        metaData: {
          code: isBridged ? 201 : 202,
          message: isBridged
            ? 'Pendaftaran PCare Terkirim ke BPJS Kesehatan'
            : isOnline
            ? 'Antrean tersimpan di sistem faskes, namun server PCare BPJS belum merespon'
            : 'Antrean tersimpan di sistem faskes (Belum terhubung ke API BPJS)',
        },
        response: {
          isBridged,
          status: isBridged ? 'BRIDGED_BPJS_OK' : isOnline ? 'BPJS_UNREACHABLE_SAVED_MYSQL' : 'PENDING_BRIDGING_MYSQL',
          bpjsResponse,
          responseStatus,
          timestamp: pcareCtx.timestamp,
        },
        headers: pcareCtx.safeHeaders,
      });
    }

    if (action === 'pcare_kunjungan' || action === 'pcare_rujukan') {
      const isReferral = action === 'pcare_rujukan';
      const isOnline = body.isOnline === true;
      const pcareCtx = buildServiceContext('pcare');
      const fallbackPcareBase =
        pcareCtx.environment === 'production'
          ? 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest'
          : 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev';
      let pcareBase: string;
      try {
        const requestedBase = body.baseUrl && String(body.baseUrl).includes('pcare') ? body.baseUrl : undefined;
        pcareBase = validateBpjsOutboundUrl(requestedBase, fallbackPcareBase);
      } catch (urlErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 400,
              message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL PCare tidak valid.',
            },
          },
          { status: 400 }
        );
      }

      const visitPayload = payload || {};
      let isBridged = false;
      let bpjsResponse: any = null;
      let noKunjungan: string | null = null;
      let noRujukan: string | null = null;
      let httpCode = 202;

      if (isOnline) {
        const endpointPath = '/kunjungan';
        const tglWib = getTodayWibDDMMYYYY();
        const kdStatusPulangBpjs =
          isReferral || visitPayload.statusPulang === '2'
            ? '4'
            : visitPayload.statusPulang === '3'
            ? '6'
            : '3';

        const bpjsKunjunganPayload = {
          noKunjungan: null,
          noKartu: visitPayload.noKartu && visitPayload.noKartu !== '-' ? visitPayload.noKartu : '',
          tglDaftar: toDDMMYYYY(visitPayload.tglDaftar),
          kdPoli: mapPoliToBpjsCode(visitPayload.kdPoli),
          keluhan: visitPayload.keluhan || '-',
          kdSadar: visitPayload.kesadaran || '01',
          sistole: Number(visitPayload.sistole) || 120,
          diastole: Number(visitPayload.diastole) || 80,
          beratBadan: Number(visitPayload.beratBadan) || 60,
          tinggiBadan: Number(visitPayload.tinggiBadan) || 165,
          respRate: Number(visitPayload.respRate) || 18,
          heartRate: Number(visitPayload.heartRate) || 78,
          lingkarPerut: Number(visitPayload.lingkarPerut) || 0,
          kdStatusPulang: kdStatusPulangBpjs,
          tglPulang: tglWib,
          kdDokter: visitPayload.kdDokter || pcareCtx.userPcare || '001',
          kdDiag1: visitPayload.kdDiag1 || visitPayload.kdDiag || 'R51',
          kdDiag2: null,
          kdDiag3: null,
          kdPoliRujukInternal: null,
          rujukLanjut:
            kdStatusPulangBpjs === '4' && visitPayload.ppkRujuk
              ? {
                  tglEstRujuk: toDDMMYYYY(visitPayload.tglEstRujuk),
                  kdppk: visitPayload.ppkRujuk,
                  subSpesialis: {
                    kdSubSpesialis1: visitPayload.poliRujuk || 'INT',
                    kdSarana: '1',
                  },
                  khusus: null,
                }
              : null,
          kdTkp: '10',
          terapi: visitPayload.terapiObat || '-',
        };

        const startTime = Date.now();
        try {
          const bpjsRes = await fetch(`${pcareBase}${endpointPath}`, {
            method: 'POST',
            headers: pcareCtx.outboundHeaders,
            body: JSON.stringify(bpjsKunjunganPayload),
            signal: AbortSignal.timeout(8000),
          });
          httpCode = bpjsRes.status;
          const rawJson = await bpjsRes.json().catch(() => null);
          const decryptedResp = rawJson?.response
            ? decryptBpjsResponse(rawJson.response, pcareCtx.consId, pcareCtx.secretKey, pcareCtx.timestamp)
            : null;
          bpjsResponse = decryptedResp ? { ...rawJson, response: decryptedResp } : rawJson;
          isBridged = bpjsRes.ok;
          if (isBridged) {
            await persistBpjsOnlineStatus(true);
          }

          const respData = decryptedResp || bpjsResponse?.response;
          const respMessage = respData?.message || respData?.noKunjungan || null;
          if (typeof respMessage === 'string' && respMessage.trim()) {
            noKunjungan = respMessage.trim();
          }
          if (isReferral && typeof respData?.noRujukan === 'string') {
            noRujukan = respData.noRujukan;
          } else if (isReferral && noKunjungan) {
            noRujukan = noKunjungan;
          }

          await mySqlDb.addBridgingLog({
            id: `br-pcare-${Date.now()}`,
            timestamp: new Date().toISOString(),
            endpoint: endpointPath,
            method: 'POST',
            requestHeader: pcareCtx.safeHeaders,
            requestPayload: bpjsKunjunganPayload,
            responseStatus: bpjsRes.status,
            responsePayload: bpjsResponse || {},
            durationMs: Date.now() - startTime,
          });
        } catch (err: any) {
          httpCode = 503;
          bpjsResponse = { error: err?.message || 'Server BPJS PCare tidak dapat dijangkau' };
          await mySqlDb.addBridgingLog({
            id: `br-pcare-${Date.now()}`,
            timestamp: new Date().toISOString(),
            endpoint: endpointPath,
            method: 'POST',
            requestHeader: pcareCtx.safeHeaders,
            requestPayload: bpjsKunjunganPayload,
            responseStatus: 503,
            responsePayload: bpjsResponse,
            durationMs: Date.now() - startTime,
          });
        }
      }

      const bridgingStatus = isBridged
        ? 'BRIDGED_BPJS_OK'
        : isOnline
        ? 'BPJS_UNREACHABLE_SAVED_MYSQL'
        : 'PENDING_BRIDGING_MYSQL';

      const visitId = `pcare-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const saved = await mySqlDb.addPcareVisit({
        id: visitId,
        noKunjungan,
        noRujukan,
        queueId: visitPayload.queueId || null,
        noKartu: visitPayload.noKartu || '-',
        nik: visitPayload.nik || null,
        namaPasien: visitPayload.namaPasien || 'Pasien',
        poliKode: visitPayload.kdPoli || 'UMU',
        poliNama: visitPayload.poliNama || 'Poli Umum',
        sistole: visitPayload.sistole !== undefined ? Number(visitPayload.sistole) : undefined,
        diastole: visitPayload.diastole !== undefined ? Number(visitPayload.diastole) : undefined,
        heartRate: visitPayload.heartRate !== undefined ? Number(visitPayload.heartRate) : undefined,
        respRate: visitPayload.respRate !== undefined ? Number(visitPayload.respRate) : undefined,
        suhu: visitPayload.suhu || undefined,
        beratBadan: visitPayload.beratBadan !== undefined ? Number(visitPayload.beratBadan) : null,
        tinggiBadan: visitPayload.tinggiBadan !== undefined ? Number(visitPayload.tinggiBadan) : null,
        kesadaran: visitPayload.kesadaran || '01',
        anamnesa: visitPayload.keluhan || null,
        diagnosaKode: visitPayload.kdDiag1 || visitPayload.kdDiag || '-',
        diagnosaNama: visitPayload.diagnosaNama || visitPayload.kdDiag1 || visitPayload.kdDiag || '-',
        terapiObat: visitPayload.terapiObat || null,
        statusPulang:
          visitPayload.statusPulangLabel ||
          (isReferral || visitPayload.statusPulang === '2'
            ? 'Rujuk Vertikal ke RS'
            : visitPayload.statusPulang === '3'
            ? 'Rujuk Horizontal'
            : 'Berobat Jalan'),
        ppkRujuk: visitPayload.ppkRujuk || null,
        namaPpkRujuk: visitPayload.namaPpkRujuk || null,
        poliRujuk: visitPayload.poliRujuk || null,
        tglRencanaRujuk: visitPayload.tglEstRujuk || null,
        catatanRujukan: visitPayload.catatan || null,
        isBridged,
        bridgingStatus,
        bpjsResponse,
      });

      if (!saved.success) {
        return NextResponse.json(
          {
            metaData: { code: 500, message: sanitizeErrorForClient(saved.error, 'Gagal menyimpan kunjungan PCare') },
            response: null,
            headers,
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        metaData: {
          code: isBridged ? 201 : 202,
          message: isBridged
            ? isReferral
              ? 'Kunjungan & Rujukan PCare terkirim ke BPJS dan tersimpan di sistem'
              : 'Kunjungan PCare terkirim ke BPJS dan tersimpan di sistem'
            : isOnline
            ? 'Tersimpan di sistem (Server BPJS PCare tidak merespon)'
            : 'Tersimpan di sistem (Bridging API BPJS sedang Nonaktif)',
        },
        response: {
          visit: saved.visit,
          noKunjungan,
          noRujukan,
          status: bridgingStatus,
          isBridged,
          httpCode,
          bpjsResponse,
          timestamp,
        },
        headers,
      });
    }

    if (action === 'antrean_add' || action === 'antrean_updatewaktu' || action === 'antrean_batal') {
      if (action === 'antrean_add' && !sessionUser) {
        const clientIp = getClientIp(req);
        if (!checkRateLimit(`kiosk_antrean_add:${clientIp}`, 30, 60 * 1000)) {
          return NextResponse.json(
            {
              metaData: {
                code: 429,
                message: 'Batas pendaftaran antrean sementara tercapai. Silakan tunggu sebentar.',
              },
              response: null,
            },
            { status: 429 }
          );
        }
      }

      const isOnline = sessionUser ? body.isOnline === true : Boolean(dbCfg?.is_online) && body.isOnline === true;
      const antrolCtx = buildServiceContext('antrol');
      const fallbackAntreanBase =
        antrolCtx.environment === 'production'
          ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
          : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';

      let antreanBase: string;
      try {
        const requestedBase =
          sessionUser && body.baseUrl && String(body.baseUrl).includes('antrean')
            ? body.baseUrl
            : undefined;
        antreanBase = validateBpjsOutboundUrl(requestedBase, fallbackAntreanBase);
      } catch (urlErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 400,
              message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL Antrean tidak valid.',
            },
          },
          { status: 400 }
        );
      }
      const isAntreanFktp = antreanBase.includes('antreanfktp');
      const rawPayload = payload || {};
      const todayWib = getTodayWibYYYYMMDD();

      let candidateCalls: Array<{ path: string; body: Record<string, any> }> = [];
      if (action === 'antrean_add') {
        const addPayload = isAntreanFktp
          ? {
              nomorkartu: rawPayload.nomorkartu || '',
              nik: rawPayload.nik || '',
              nohp: rawPayload.nohp || '080000000000',
              kodepoli: mapPoliToBpjsCode(rawPayload.kodepoli),
              namapoli: rawPayload.namapoli || 'Poli Umum',
              norm: rawPayload.norm || rawPayload.patientId || '-',
              tanggalperiksa: rawPayload.tanggalperiksa || todayWib,
              kodedokter: rawPayload.kodedokter || 1,
              namadokter: rawPayload.namadokter || 'Dokter Umum',
              jampraktek: rawPayload.jampraktek || '08:00-16:00',
              nomorantrean: rawPayload.nomorantrean || 'A-001',
              angkaantrean: rawPayload.angkaantrean || 1,
              keterangan: rawPayload.keterangan || 'Peserta harap datang 15 menit lebih awal',
            }
          : rawPayload;
        candidateCalls = [{ path: '/antrean/add', body: addPayload }];
      } else if (action === 'antrean_batal') {
        const batalPayload = isAntreanFktp
          ? {
              tanggalperiksa: rawPayload.tanggalperiksa || todayWib,
              kodepoli: mapPoliToBpjsCode(rawPayload.kodepoli),
              nomorkartu: rawPayload.nomorkartu || '',
              kodebooking: rawPayload.kodebooking,
              nomorantrean: rawPayload.nomorantrean,
              keterangan: rawPayload.keterangan || 'Dibatalkan oleh faskes/pasien',
            }
          : rawPayload;
        candidateCalls = [{ path: '/antrean/batal', body: batalPayload }];
      } else {
        if (isAntreanFktp) {
          candidateCalls = [
            {
              path: '/antrean/panggil',
              body: {
                tanggalperiksa: rawPayload.tanggalperiksa || todayWib,
                kodepoli: mapPoliToBpjsCode(rawPayload.kodepoli),
                nomorkartu: rawPayload.nomorkartu || '',
                nomorantrean: rawPayload.nomorantrean || rawPayload.kodebooking || '',
                status: Number(rawPayload.taskid) >= 6 ? 2 : 1,
                waktu: rawPayload.waktu || Date.now(),
              },
            },
            {
              path: '/antrean/updatewaktu',
              body: rawPayload,
            },
          ];
        } else {
          candidateCalls = [{ path: '/antrean/updatewaktu', body: rawPayload }];
        }
      }

      if (!isOnline) {
        return NextResponse.json(
          {
            metaData: {
              code: 202,
              message: 'Belum terhubung ke API BPJS — Transaksi tersimpan di sistem.',
            },
            response: { isBridged: false, timestamp: antrolCtx.timestamp },
            headers: antrolCtx.safeHeaders,
          },
          { status: 202 }
        );
      }

      const startTime = Date.now();
      let lastRes: Response | null = null;
      let lastData: any = null;
      let lastError: any = null;

      for (const call of candidateCalls) {
        try {
          const bpjsRes = await fetch(`${antreanBase}${call.path}`, {
            method: 'POST',
            headers: antrolCtx.outboundHeaders,
            body: JSON.stringify(call.body),
            signal: AbortSignal.timeout(8000),
          });
          lastRes = bpjsRes;
          const rawJson = await bpjsRes.json().catch(() => null);
          lastData = rawJson?.response
            ? { ...rawJson, response: decryptBpjsResponse(rawJson.response, antrolCtx.consId, antrolCtx.secretKey, antrolCtx.timestamp) }
            : rawJson;

          if (bpjsRes.ok) {
            await persistBpjsOnlineStatus(true);
            return NextResponse.json(
              {
                metaData: lastData?.metaData || lastData?.metadata || { code: bpjsRes.status, message: bpjsRes.statusText },
                response: lastData?.response || lastData,
                endpointUsed: `${antreanBase}${call.path}`,
                durationMs: Date.now() - startTime,
                headers: antrolCtx.safeHeaders,
              },
              { status: bpjsRes.status }
            );
          }

          if (bpjsRes.status !== 404) {
            break;
          }
        } catch (err: any) {
          lastError = err;
          break;
        }
      }

      if (lastRes) {
        return NextResponse.json(
          {
            metaData: lastData?.metaData || lastData?.metadata || { code: lastRes.status, message: lastRes.statusText },
            response: lastData?.response || lastData,
            durationMs: Date.now() - startTime,
            headers: antrolCtx.safeHeaders,
          },
          { status: lastRes.status }
        );
      }

      return NextResponse.json(
        {
          metaData: {
            code: 503,
            message: lastError?.message || 'Gagal menghubungi Web Service Antrean BPJS',
          },
          response: null,
          durationMs: Date.now() - startTime,
          headers: antrolCtx.safeHeaders,
        },
        { status: 503 }
      );
    }

    if (action === 'pending_status') {
      const pendingData = await mySqlDb.getPendingBpjsSyncData();
      const pendingQueues = pendingData.pendingQueues || [];
      const pendingVisits = pendingData.pendingVisits || [];

      return NextResponse.json({
        metaData: {
          code: 200,
          message: pendingData.success
            ? 'Status data tertunda berhasil dimuat'
            : 'Penyimpanan server belum tersedia pada pratinjau ini',
        },
        response: {
          dbConnected: pendingData.success,
          pendingQueuesCount: pendingQueues.length,
          pendingVisitsCount: pendingVisits.length,
          totalPending: pendingQueues.length + pendingVisits.length,
          pendingQueues: pendingQueues.slice(0, 20).map((q) => ({
            id: q.id,
            nomorAntrean: q.nomorAntrean,
            namaPasien: q.namaPasien,
            poliNama: q.poliNama,
            status: q.status,
            waktuDaftar: q.waktuDaftar,
          })),
          pendingVisits: pendingVisits.slice(0, 20).map((v) => ({
            id: v.id,
            namaPasien: v.namaPasien,
            noKartu: v.noKartu,
            poliNama: v.poliNama,
            diagnosaKode: v.diagnosaKode,
            statusPulang: v.statusPulang,
            createdAt: v.createdAt,
          })),
        },
        headers,
      });
    }

    if (action === 'sync_pending_bpjs') {
      const pendingData = await mySqlDb.getPendingBpjsSyncData();
      if (!pendingData.success) {
        return NextResponse.json({
          metaData: {
            code: 200,
            message: 'Penyimpanan server pusat belum aktif di pratinjau cloud ini.',
          },
          response: {
            dbConnected: false,
            totalPendingBefore: 0,
            queuesUploaded: 0,
            queuesFailed: 0,
            visitsUploaded: 0,
            visitsFailed: 0,
            uploadedTotal: 0,
            failedTotal: 0,
            remainingPending: 0,
            results: [],
          },
          headers,
        });
      }

      const pendingQueues = pendingData.pendingQueues || [];
      const pendingVisits = pendingData.pendingVisits || [];
      const totalPendingBefore = pendingQueues.length + pendingVisits.length;

      if (totalPendingBefore === 0) {
        return NextResponse.json({
          metaData: {
            code: 200,
            message: 'Semua data antrean dan kunjungan sudah tersinkron dengan BPJS Bridging.',
          },
          response: {
            dbConnected: true,
            totalPendingBefore: 0,
            queuesUploaded: 0,
            queuesFailed: 0,
            visitsUploaded: 0,
            visitsFailed: 0,
            uploadedTotal: 0,
            failedTotal: 0,
            remainingPending: 0,
            results: [],
          },
          headers,
        });
      }

      const envIsProd =
        body.environment === 'tester'
          ? false
          : body.environment === 'production' ||
            (Boolean(body.baseUrl) &&
              !String(body.baseUrl).includes('dev') &&
              !String(body.baseUrl).includes('tester')) ||
            dbCfg?.environment !== 'tester';

      const resolvedSyncEnv = envIsProd ? 'production' : 'tester';
      const antrolSyncCtx = buildServiceContext('antrol', resolvedSyncEnv);
      const pcareSyncCtx = buildServiceContext('pcare', resolvedSyncEnv);

      const fallbackAntreanBase = envIsProd
        ? 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp'
        : 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev';

      const fallbackPcareBase = envIsProd
        ? 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest'
        : 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev';

      let antreanBase: string;
      let pcareBase: string;
      try {
        const reqAntrean = body.baseUrl && String(body.baseUrl).includes('antrean') ? body.baseUrl : undefined;
        const reqPcare = body.baseUrl && String(body.baseUrl).includes('pcare') ? body.baseUrl : undefined;
        antreanBase = validateBpjsOutboundUrl(reqAntrean, fallbackAntreanBase);
        pcareBase = validateBpjsOutboundUrl(reqPcare, fallbackPcareBase);
      } catch (urlErr: unknown) {
        return NextResponse.json(
          {
            metaData: {
              code: 400,
              message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL sinkronisasi tidak valid.',
            },
          },
          { status: 400 }
        );
      }

      const isAntreanFktp = antreanBase.includes('antreanfktp');
      const antreanHeaders = antrolSyncCtx.outboundHeaders;
      const pcareHeaders = pcareSyncCtx.outboundHeaders;

      const results: Array<{
        type: 'ANTREAN' | 'PCARE';
        id: string;
        label: string;
        status: 'UPLOADED' | 'FAILED';
        httpStatus?: number;
        noKunjungan?: string | null;
        noRujukan?: string | null;
        message: string;
      }> = [];

      let queuesUploaded = 0;
      let queuesFailed = 0;
      let visitsUploaded = 0;
      let visitsFailed = 0;
      let antreanUnreachable = false;
      let pcareUnreachable = false;

      // 1. Upload pending Antrean items
      for (const q of pendingQueues) {
        const label = `${q.nomorAntrean} · ${q.namaPasien}`;
        if (antreanUnreachable) {
          queuesFailed += 1;
          results.push({
            type: 'ANTREAN',
            id: q.id,
            label,
            status: 'FAILED',
            httpStatus: 503,
            message: 'Dilewati: Server Antrean BPJS tidak dapat dijangkau (Timeout).',
          });
          continue;
        }

        const tglPeriksa = q.waktuDaftar
          ? new Date(q.waktuDaftar).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
          : getTodayWibYYYYMMDD();

        const isCancelled = q.status === 'BATAL';
        const endpointPath = isCancelled ? '/antrean/batal' : '/antrean/add';
        const reqBody = isCancelled
          ? {
              tanggalperiksa: tglPeriksa,
              kodepoli: mapPoliToBpjsCode(q.poliKode),
              nomorkartu: q.noBpjs || '',
              kodebooking: q.kodeBooking,
              nomorantrean: q.nomorAntrean,
              keterangan: 'Dibatalkan oleh petugas faskes/pasien',
            }
          : isAntreanFktp
          ? {
              nomorkartu: q.noBpjs || '',
              nik: q.nik || '',
              nohp: q.noHp || '080000000000',
              kodepoli: mapPoliToBpjsCode(q.poliKode),
              namapoli: q.poliNama || 'Poli Umum',
              norm: q.patientId || '-',
              tanggalperiksa: tglPeriksa,
              kodedokter: 1,
              namadokter: q.dokterNama || 'Dokter Umum',
              jampraktek: '08:00-16:00',
              nomorantrean: q.nomorAntrean,
              angkaantrean: q.nomorUrut || 1,
              keterangan: 'Sinkronisasi otomatis antrean tersimpan sistem',
            }
          : {
              kodebooking: q.kodeBooking,
              jenispasien: q.tipePasien,
              nomorkartu: q.noBpjs || '',
              nik: q.nik || '',
              nohp: q.noHp || '080000000000',
              kodepoli: mapPoliToBpjsCode(q.poliKode),
              namapoli: q.poliNama || 'Poli Umum',
              norm: q.patientId || '-',
              tanggalperiksa: tglPeriksa,
              nomorantrean: q.nomorAntrean,
              angkaantrean: q.nomorUrut || 1,
              estimasidilayani: Date.now(),
              namadokter: q.dokterNama || 'Dokter Umum',
            };

        const startTime = Date.now();
        try {
          const bpjsRes = await fetch(`${antreanBase}${endpointPath}`, {
            method: 'POST',
            headers: antreanHeaders,
            body: JSON.stringify(reqBody),
            signal: AbortSignal.timeout(8000),
          });
          const rawJson = await bpjsRes.json().catch(() => null);
          const parsedData = rawJson?.response
            ? { ...rawJson, response: decryptBpjsResponse(rawJson.response, antrolSyncCtx.consId, antrolSyncCtx.secretKey, antrolSyncCtx.timestamp) }
            : rawJson;

          const metaObj = parsedData?.metaData || parsedData?.metadata || {};
          const metaCodeNum = metaObj?.code !== undefined ? Number(metaObj.code) : NaN;
          const isSuccess =
            (bpjsRes.ok && (Number.isNaN(metaCodeNum) || metaCodeNum < 400)) ||
            metaCodeNum === 200 ||
            metaCodeNum === 201;

          await mySqlDb.addBridgingLog({
            id: `br-sync-q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: new Date().toISOString(),
            endpoint: `${endpointPath} (Auto-Sync)`,
            method: 'POST',
            requestHeader: antrolSyncCtx.safeHeaders,
            requestPayload: reqBody,
            responseStatus: Number.isNaN(metaCodeNum) ? bpjsRes.status : metaCodeNum,
            responsePayload: parsedData || {},
            durationMs: Date.now() - startTime,
          });

          if (isSuccess) {
            // If queue already advanced beyond MENUNGGU while offline, notify call status too
            if (!isCancelled && q.status !== 'MENUNGGU') {
              const statusPath = isAntreanFktp ? '/antrean/panggil' : '/antrean/updatewaktu';
              const statusBody = isAntreanFktp
                ? {
                    tanggalperiksa: tglPeriksa,
                    kodepoli: mapPoliToBpjsCode(q.poliKode),
                    nomorkartu: q.noBpjs || '',
                    nomorantrean: q.nomorAntrean,
                    status: q.status === 'SELESAI' ? 2 : 1,
                    waktu: Date.now(),
                  }
                : {
                    kodebooking: q.kodeBooking,
                    taskid: q.bpjsTaskId || (q.status === 'SELESAI' ? 6 : 4),
                    waktu: Date.now(),
                  };
              fetch(`${antreanBase}${statusPath}`, {
                method: 'POST',
                headers: antreanHeaders,
                body: JSON.stringify(statusBody),
                signal: AbortSignal.timeout(5000),
              }).catch(() => {});
            }

            await mySqlDb.updateQueue(q.id, { isSyncedBpjs: true });
            queuesUploaded += 1;
            results.push({
              type: 'ANTREAN',
              id: q.id,
              label,
              status: 'UPLOADED',
              httpStatus: bpjsRes.status,
              message: metaObj?.message || 'Antrean berhasil diunggah ke BPJS Bridging',
            });
          } else {
            queuesFailed += 1;
            results.push({
              type: 'ANTREAN',
              id: q.id,
              label,
              status: 'FAILED',
              httpStatus: bpjsRes.status,
              message: metaObj?.message || `Ditolak server BPJS (HTTP ${bpjsRes.status})`,
            });
          }
        } catch (err: any) {
          queuesFailed += 1;
          const isTimeoutOrConn =
            err?.name === 'TimeoutError' ||
            err?.name === 'AbortError' ||
            err?.cause?.code === 'ECONNREFUSED' ||
            err?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT';
          if (isTimeoutOrConn) {
            antreanUnreachable = true;
          }
          await mySqlDb.addBridgingLog({
            id: `br-sync-q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: new Date().toISOString(),
            endpoint: `${endpointPath} (Auto-Sync)`,
            method: 'POST',
            requestHeader: antrolSyncCtx.safeHeaders,
            requestPayload: reqBody,
            responseStatus: 503,
            responsePayload: { error: err?.message || 'Timeout menghubungi Web Service Antrean BPJS' },
            durationMs: Date.now() - startTime,
          });
          results.push({
            type: 'ANTREAN',
            id: q.id,
            label,
            status: 'FAILED',
            httpStatus: 503,
            message: err?.message || 'Server Antrean BPJS tidak dapat dijangkau',
          });
        }
      }

      // 2. Upload pending PCare Visits / Referrals
      for (const v of pendingVisits) {
        const label = `${v.namaPasien} [${v.diagnosaKode || '-'}]`;
        if (pcareUnreachable) {
          visitsFailed += 1;
          results.push({
            type: 'PCARE',
            id: v.id,
            label,
            status: 'FAILED',
            httpStatus: 503,
            message: 'Dilewati: Server PCare BPJS tidak dapat dijangkau (Timeout).',
          });
          continue;
        }

        const tglDaftarDate = v.createdAt
          ? new Date(v.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
          : getTodayWibYYYYMMDD();
        const isReferral = v.statusPulang.toLowerCase().includes('rujuk') && Boolean(v.ppkRujuk);
        const kdStatusPulangBpjs =
          v.statusPulang.toLowerCase().includes('horizontal')
            ? '6'
            : isReferral
            ? '4'
            : '3';

        const bpjsKunjunganPayload = {
          noKunjungan: null,
          noKartu: v.noKartu && v.noKartu !== '-' ? v.noKartu : '',
          tglDaftar: toDDMMYYYY(tglDaftarDate),
          kdPoli: mapPoliToBpjsCode(v.poliKode),
          keluhan: v.anamnesa || '-',
          kdSadar: v.kesadaran || '01',
          sistole: Number(v.sistole) || 120,
          diastole: Number(v.diastole) || 80,
          beratBadan: Number(v.beratBadan) || 60,
          tinggiBadan: Number(v.tinggiBadan) || 165,
          respRate: Number(v.respRate) || 18,
          heartRate: Number(v.heartRate) || 78,
          lingkarPerut: 0,
          kdStatusPulang: kdStatusPulangBpjs,
          tglPulang: toDDMMYYYY(tglDaftarDate),
          kdDokter: pcareSyncCtx.userPcare || '001',
          kdDiag1: v.diagnosaKode || 'R51',
          kdDiag2: null,
          kdDiag3: null,
          kdPoliRujukInternal: null,
          rujukLanjut:
            kdStatusPulangBpjs === '4' && v.ppkRujuk
              ? {
                  tglEstRujuk: toDDMMYYYY(v.tglRencanaRujuk || tglDaftarDate),
                  kdppk: v.ppkRujuk,
                  subSpesialis: {
                    kdSubSpesialis1: v.poliRujuk || 'INT',
                    kdSarana: '1',
                  },
                  khusus: null,
                }
              : null,
          kdTkp: '10',
          terapi: v.terapiObat || '-',
        };

        const startTime = Date.now();
        try {
          const bpjsRes = await fetch(`${pcareBase}/kunjungan`, {
            method: 'POST',
            headers: pcareHeaders,
            body: JSON.stringify(bpjsKunjunganPayload),
            signal: AbortSignal.timeout(8000),
          });
          const rawJson = await bpjsRes.json().catch(() => null);
          const decryptedResp = rawJson?.response
            ? decryptBpjsResponse(rawJson.response, pcareSyncCtx.consId, pcareSyncCtx.secretKey, pcareSyncCtx.timestamp)
            : null;
          const bpjsResponse = decryptedResp ? { ...rawJson, response: decryptedResp } : rawJson;

          const metaObj = bpjsResponse?.metaData || bpjsResponse?.metadata || {};
          const metaCodeNum = metaObj?.code !== undefined ? Number(metaObj.code) : NaN;
          const isSuccess =
            (bpjsRes.ok && (Number.isNaN(metaCodeNum) || metaCodeNum < 400)) ||
            metaCodeNum === 200 ||
            metaCodeNum === 201;

          await mySqlDb.addBridgingLog({
            id: `br-sync-v-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: new Date().toISOString(),
            endpoint: '/kunjungan (Auto-Sync)',
            method: 'POST',
            requestHeader: pcareSyncCtx.safeHeaders,
            requestPayload: bpjsKunjunganPayload,
            responseStatus: Number.isNaN(metaCodeNum) ? bpjsRes.status : metaCodeNum,
            responsePayload: bpjsResponse || {},
            durationMs: Date.now() - startTime,
          });

          if (isSuccess) {
            const respData = decryptedResp || bpjsResponse?.response;
            const respMessage = respData?.message || respData?.noKunjungan || null;
            const noKunjungan = typeof respMessage === 'string' && respMessage.trim() ? respMessage.trim() : null;
            const noRujukan =
              isReferral && typeof respData?.noRujukan === 'string'
                ? respData.noRujukan
                : isReferral
                ? noKunjungan
                : null;

            await mySqlDb.markPcareVisitBridged(v.id, {
              noKunjungan,
              noRujukan,
              bridgingStatus: 'BRIDGED_BPJS_OK',
              bpjsResponse,
            });
            visitsUploaded += 1;
            results.push({
              type: 'PCARE',
              id: v.id,
              label,
              status: 'UPLOADED',
              httpStatus: bpjsRes.status,
              noKunjungan,
              noRujukan,
              message: metaObj?.message || 'Kunjungan PCare berhasil diunggah ke BPJS',
            });
          } else {
            visitsFailed += 1;
            results.push({
              type: 'PCARE',
              id: v.id,
              label,
              status: 'FAILED',
              httpStatus: bpjsRes.status,
              message: metaObj?.message || `Ditolak server PCare BPJS (HTTP ${bpjsRes.status})`,
            });
          }
        } catch (err: any) {
          visitsFailed += 1;
          const isTimeoutOrConn =
            err?.name === 'TimeoutError' ||
            err?.name === 'AbortError' ||
            err?.cause?.code === 'ECONNREFUSED' ||
            err?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT';
          if (isTimeoutOrConn) {
            pcareUnreachable = true;
          }
          await mySqlDb.addBridgingLog({
            id: `br-sync-v-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: new Date().toISOString(),
            endpoint: '/kunjungan (Auto-Sync)',
            method: 'POST',
            requestHeader: pcareSyncCtx.safeHeaders,
            requestPayload: bpjsKunjunganPayload,
            responseStatus: 503,
            responsePayload: { error: err?.message || 'Timeout menghubungi Web Service PCare BPJS' },
            durationMs: Date.now() - startTime,
          });
          results.push({
            type: 'PCARE',
            id: v.id,
            label,
            status: 'FAILED',
            httpStatus: 503,
            message: err?.message || 'Server PCare BPJS tidak dapat dijangkau',
          });
        }
      }

      const uploadedTotal = queuesUploaded + visitsUploaded;
      const failedTotal = queuesFailed + visitsFailed;
      const remainingPending = Math.max(0, totalPendingBefore - uploadedTotal);

      if (uploadedTotal > 0) {
        await persistBpjsOnlineStatus(true);
        await mySqlDb.addSecurityLog({
          id: `sec-sync-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actor: pcareSyncCtx.userPcare || 'Bridging Auto-Sync',
          action: 'EXPORT',
          status: 'SUCCESS',
          details: `Sinkronisasi BPJS berhasil mengunggah ${uploadedTotal} data tertunda (${queuesUploaded} antrean, ${visitsUploaded} kunjungan PCare).`,
        });
      }

      return NextResponse.json({
        metaData: {
          code: uploadedTotal > 0 ? 200 : 207,
          message:
            uploadedTotal > 0
              ? `${uploadedTotal} data tertunda berhasil diunggah ke API BPJS Bridging${failedTotal > 0 ? ` (${failedTotal} gagal/tertunda ulang)` : ''}.`
              : `Belum ada data yang berhasil diunggah ke BPJS (${failedTotal} tertunda gagal menghubungi server BPJS).`,
        },
        response: {
          dbConnected: true,
          totalPendingBefore,
          queuesUploaded,
          queuesFailed,
          visitsUploaded,
          visitsFailed,
          uploadedTotal,
          failedTotal,
          remainingPending,
          results,
          syncedAt: new Date().toISOString(),
        },
        headers,
      });
    }

    return NextResponse.json(
      {
        metaData: { code: 400, message: 'Aksi bridging tidak dikenali atau tidak diizinkan.' },
      },
      { status: 400 }
    );
  } catch (error: unknown) {
    return NextResponse.json(
      {
        metaData: { code: 500, message: sanitizeErrorForClient(error, 'Terjadi kesalahan internal server bridging') },
      },
      { status: 500 }
    );
  }
}
