import { NextRequest, NextResponse } from 'next/server';
import { mySqlDb, testMySqlConnection, initMySqlSchema } from '@/lib/mysql-db';
import { sanitizeBpjsConfigForClient, writeServerBpjsCredentialsStore } from '@/lib/bpjs-server-config';
import { maskName } from '@/lib/encrypted-db';
import {
  ADMIN_ROLES,
  BpjsUrlValidationError,
  checkRateLimit,
  CONFIG_ADMIN_ROLES,
  getAuthenticatedUser,
  getClientIp,
  requireStaffSession,
  sanitizeErrorForClient,
  validateBpjsOutboundUrl,
  verifySameOriginCsrf,
} from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getAuthenticatedUser(req);
    const data = await mySqlDb.getAllData();
    const safeConfig = sanitizeBpjsConfigForClient(data.config);
    const poliList = await mySqlDb.getPoliList();

    if (!sessionUser) {
      const publicQueues = (data.queues || []).map((q) => ({
        id: q.id,
        nomorAntrean: q.nomorAntrean,
        prefix: q.prefix,
        nomorUrut: q.nomorUrut,
        tipePasien: q.tipePasien,
        poliKode: q.poliKode,
        poliNama: q.poliNama,
        dokterNama: q.dokterNama,
        ruangNama: q.ruangNama,
        patientId: '',
        nik: '',
        noBpjs: '',
        namaPasien: maskName(q.namaPasien),
        status: q.status,
        waktuDaftar: q.waktuDaftar,
        waktuDipanggil: q.waktuDipanggil,
        estimasiWaktuTungguMenit: q.estimasiWaktuTungguMenit,
        estimasiJamPanggil: q.estimasiJamPanggil,
        bpjsTaskId: q.bpjsTaskId,
        kodeBooking: '',
        isSyncedBpjs: q.isSyncedBpjs,
        panggilanKe: q.panggilanKe,
      }));

      const publicConfig = {
        kdFaskes: safeConfig.kdFaskes,
        namaFaskes: safeConfig.namaFaskes,
        jenisBridging: safeConfig.jenisBridging,
        consId: '',
        secretKey: '',
        userKey: '',
        consIdPcare: '',
        secretKeyPcare: '',
        userKeyPcare: '',
        consIdAntrol: '',
        secretKeyAntrol: '',
        userKeyAntrol: '',
        userPcareDev: '',
        passPcareDev: '',
        emailFaskes: safeConfig.emailFaskes,
        environment: safeConfig.environment,
        baseUrl: safeConfig.baseUrl,
        isOnline: safeConfig.isOnline,
        lastSyncTimestamp: safeConfig.lastSyncTimestamp,
      };

      return NextResponse.json({
        success: true,
        authenticated: false,
        data: {
          source: data.source,
          patients: [],
          queues: publicQueues,
          config: publicConfig,
          securityLogs: [],
          bridgingLogs: [],
          users: [],
          poliList,
        },
      });
    }

    const isAdmin = ADMIN_ROLES.includes(sessionUser.role as any);
    const users = isAdmin ? await mySqlDb.getUsers() : [];
    const mysqlStatus = isAdmin ? mySqlDb.getStatus() : undefined;

    return NextResponse.json({
      success: true,
      authenticated: true,
      data: {
        ...data,
        config: safeConfig,
        securityLogs: isAdmin ? data.securityLogs : [],
        users,
        poliList,
      },
      ...(mysqlStatus ? { mysql: mysqlStatus } : {}),
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: sanitizeErrorForClient(error, 'Gagal memuat data sistem') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOriginCsrf(req)) {
      return NextResponse.json(
        { success: false, message: 'Permintaan lintas origin ditolak.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { action, payload } = body;

    switch (action) {
      case 'reset_password': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const { username, newPassword } = payload || {};
        if (!username || typeof username !== 'string') {
          return NextResponse.json({ success: false, message: 'Username target wajib ditentukan' }, { status: 400 });
        }
        const result = await mySqlDb.resetPassword(username, auth.user.username, newPassword);
        return NextResponse.json(result, { status: result.success ? 200 : 400 });
      }

      case 'update_user': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const { id, namaLengkap, nip, role, isActive } = payload || {};
        if (!id) {
          return NextResponse.json({ success: false, message: 'ID akun wajib ditentukan' }, { status: 400 });
        }
        const result = await mySqlDb.updateUser(id, { namaLengkap, nip, role, isActive });
        return NextResponse.json(result);
      }

      case 'update_poli': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const { kode, updates } = payload || {};
        if (!kode) {
          return NextResponse.json({ success: false, message: 'Kode poli wajib ditentukan' }, { status: 400 });
        }
        const result = await mySqlDb.updatePoli(kode, updates || {});
        return NextResponse.json(result);
      }

      case 'add_queue': {
        const sessionUser = await getAuthenticatedUser(req);
        if (!sessionUser) {
          const clientIp = getClientIp(req);
          if (!checkRateLimit(`kiosk_queue:${clientIp}`, 30, 60 * 1000)) {
            return NextResponse.json(
              { success: false, message: 'Batas pendaftaran antrean sementara tercapai. Silakan tunggu sebentar.' },
              { status: 429 }
            );
          }
        }

        if (!payload || typeof payload !== 'object' || !payload.namaPasien || !payload.poliKode) {
          return NextResponse.json(
            { success: false, message: 'Data antrean tidak lengkap.' },
            { status: 400 }
          );
        }

        const sanitizedQueue = sessionUser
          ? payload
          : {
              ...payload,
              status: 'MENUNGGU',
              bpjsTaskId: 1,
              isSyncedBpjs: false,
              panggilanKe: 0,
            };

        const item = await mySqlDb.addQueue(sanitizedQueue);
        return NextResponse.json({ success: true, item });
      }

      case 'update_queue': {
        const auth = await requireStaffSession(req);
        if (!auth.ok) return auth.response;

        const { id, updates } = payload || {};
        if (!id || !updates) {
          return NextResponse.json({ success: false, message: 'ID dan pembaruan antrean wajib diisi.' }, { status: 400 });
        }
        await mySqlDb.updateQueue(id, updates);
        return NextResponse.json({ success: true });
      }

      case 'add_patient': {
        const sessionUser = await getAuthenticatedUser(req);
        if (!sessionUser) {
          const clientIp = getClientIp(req);
          if (!checkRateLimit(`kiosk_patient:${clientIp}`, 30, 60 * 1000)) {
            return NextResponse.json(
              { success: false, message: 'Batas pendaftaran sementara tercapai. Silakan tunggu sebentar.' },
              { status: 429 }
            );
          }
        }

        if (!payload || typeof payload !== 'object' || !payload.nama || !payload.nik) {
          return NextResponse.json(
            { success: false, message: 'Data pasien (nama & NIK) wajib diisi.' },
            { status: 400 }
          );
        }

        const patient = await mySqlDb.addPatient(payload);
        return NextResponse.json({ success: true, patient });
      }

      case 'update_config': {
        const auth = await requireStaffSession(req, CONFIG_ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const cfgUpdates = { ...(payload || {}) };
        if (cfgUpdates.baseUrl) {
          try {
            cfgUpdates.baseUrl = validateBpjsOutboundUrl(cfgUpdates.baseUrl, cfgUpdates.baseUrl);
          } catch (urlErr: unknown) {
            return NextResponse.json(
              {
                success: false,
                message: urlErr instanceof BpjsUrlValidationError ? urlErr.message : 'Base URL tidak valid',
              },
              { status: 400 }
            );
          }
        }

        writeServerBpjsCredentialsStore(cfgUpdates);
        try {
          await mySqlDb.updateConfig(cfgUpdates);
        } catch {
          // Ignore if MySQL is offline in cloud preview; server store updated above
        }
        return NextResponse.json({ success: true, message: 'Konfigurasi faskes berhasil diperbarui' });
      }

      case 'add_security_log': {
        const auth = await requireStaffSession(req);
        if (!auth.ok) return auth.response;

        await mySqlDb.addSecurityLog({
          ...(payload || {}),
          actor: `${auth.user.namaLengkap} (${auth.user.username})`,
        });
        return NextResponse.json({ success: true });
      }

      case 'add_bridging_log': {
        const auth = await requireStaffSession(req);
        if (!auth.ok) return auth.response;

        await mySqlDb.addBridgingLog(payload);
        return NextResponse.json({ success: true });
      }

      case 'test_mysql': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const result = await testMySqlConnection();
        return NextResponse.json({ success: true, result });
      }

      case 'init_schema': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const result = await initMySqlSchema();
        return NextResponse.json(result);
      }

      case 'export_table': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const { table } = payload || {};
        try {
          const sql = await mySqlDb.exportTableSql(String(table || 'queues'));
          return NextResponse.json({ success: true, table, sql });
        } catch (err: unknown) {
          return NextResponse.json(
            { success: false, message: err instanceof Error ? err.message : 'Ekspor tabel ditolak' },
            { status: 400 }
          );
        }
      }

      case 'get_schema': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const sql = mySqlDb.getSchemaSql();
        return NextResponse.json({ success: true, sql });
      }

      case 'get_procedures': {
        const auth = await requireStaffSession(req, ADMIN_ROLES);
        if (!auth.ok) return auth.response;

        const sql = mySqlDb.getProceduresSql();
        return NextResponse.json({ success: true, sql });
      }

      default:
        return NextResponse.json(
          { success: false, error: 'Aksi tidak dikenali atau tidak diizinkan.' },
          { status: 400 }
        );
    }
  } catch (error: unknown) {
    return NextResponse.json(
      { success: false, error: sanitizeErrorForClient(error, 'Terjadi kesalahan pemrosesan data') },
      { status: 500 }
    );
  }
}
