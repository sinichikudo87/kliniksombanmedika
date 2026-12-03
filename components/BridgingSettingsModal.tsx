'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueue } from '@/lib/queue-context';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';
import { getBpjsHeaders, resolveBpjsBaseUrlForEnv } from '@/lib/bpjs-bridging';
import { showSwalSuccess, showSwalError } from '@/lib/swal';
import {
  X,
  ShieldCheck,
  Zap,
  CheckCircle2,
  AlertCircle,
  Copy,
  RefreshCw,
  Server,
  Lock,
  FileSpreadsheet,
  Download,
  ExternalLink,
  Check,
  Globe,
  FileCode,
  AlertTriangle,
  ArrowRight,
  UserCheck,
  Stethoscope,
  Pill,
  Smartphone,
  Layers,
  Info,
  Building2,
  BedDouble,
  UploadCloud,
} from 'lucide-react';
import { WS_FKTP_ENDPOINTS } from '@/types/queue';
import { exportWsFktpExcel } from '@/lib/client-excel-export';

export interface BpjsEndpointOption {
  value: string;
  name: string;
  moduleKey: 'PCARE' | 'VCLAIM' | 'APLICARE' | 'ANTREAN';
  moduleNumber: number;
  moduleName: string;
  env: 'tester' | 'production';
  envLabel: string;
  targetFaskes: string;
  description: string;
}

export const BPJS_BRIDGING_ENDPOINT_OPTIONS: BpjsEndpointOption[] = [
  // 1. PCare (Primary Care)
  {
    value: 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev',
    name: 'PCare Dev / Tester (Primary Care FKTP)',
    moduleKey: 'PCARE',
    moduleNumber: 1,
    moduleName: 'PCare (Primary Care)',
    env: 'tester',
    envLabel: 'Development / Tester',
    targetFaskes: 'FKTP (Puskesmas, Klinik, Praktik Dokter Mandiri)',
    description: 'Digunakan oleh fasilitas kesehatan tingkat pertama (Puskesmas, klinik, praktek dokter) untuk pendaftaran, pemeriksaan, diagnosis, dan rujukan.',
  },
  {
    value: 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest',
    name: 'PCare Production (Primary Care Live)',
    moduleKey: 'PCARE',
    moduleNumber: 1,
    moduleName: 'PCare (Primary Care)',
    env: 'production',
    envLabel: 'Production (Live)',
    targetFaskes: 'FKTP (Puskesmas, Klinik, Praktik Dokter Mandiri)',
    description: 'Digunakan oleh fasilitas kesehatan tingkat pertama (Puskesmas, klinik, praktek dokter) untuk pendaftaran, pemeriksaan, diagnosis, dan rujukan.',
  },

  // 2. VClaim (Virtual Claim)
  {
    value: 'https://apijkn-dev.bpjs-kesehatan.go.id/vclaim-rest-dev',
    name: 'VClaim Dev / Tester (Virtual Claim RS)',
    moduleKey: 'VCLAIM',
    moduleNumber: 2,
    moduleName: 'VClaim (Virtual Claim)',
    env: 'tester',
    envLabel: 'Development / Tester',
    targetFaskes: 'FKRTL (Khusus Rumah Sakit)',
    description: 'Digunakan oleh rumah sakit untuk pembuatan SEP dan pengajuan klaim biaya pelayanan.',
  },
  {
    value: 'https://apijkn.bpjs-kesehatan.go.id/vclaim-rest',
    name: 'VClaim Production (Virtual Claim Live RS)',
    moduleKey: 'VCLAIM',
    moduleNumber: 2,
    moduleName: 'VClaim (Virtual Claim)',
    env: 'production',
    envLabel: 'Production (Live)',
    targetFaskes: 'FKRTL (Khusus Rumah Sakit)',
    description: 'Digunakan oleh rumah sakit untuk pembuatan SEP dan pengajuan klaim biaya pelayanan.',
  },

  // 3. Aplicare
  {
    value: 'https://apijkn-dev.bpjs-kesehatan.go.id/aplicaresws/rest',
    name: 'Aplicare Dev / Tester (Ketersediaan Kamar & Jadwal)',
    moduleKey: 'APLICARE',
    moduleNumber: 3,
    moduleName: 'Aplicare',
    env: 'tester',
    envLabel: 'Development / Tester',
    targetFaskes: 'RS & Klinik Rawat Inap',
    description: 'Sistem keterbukaan informasi ketersediaan kamar dan jadwal layanan faskes.',
  },
  {
    value: 'https://apijkn.bpjs-kesehatan.go.id/aplicaresws/rest',
    name: 'Aplicare Production (Live Kamar & Jadwal)',
    moduleKey: 'APLICARE',
    moduleNumber: 3,
    moduleName: 'Aplicare',
    env: 'production',
    envLabel: 'Production (Live)',
    targetFaskes: 'RS & Klinik Rawat Inap',
    description: 'Sistem keterbukaan informasi ketersediaan kamar dan jadwal layanan faskes.',
  },

  // 4. Antrean Online (MJKN)
  {
    value: 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev',
    name: 'Antrean FKTP Dev / Tester (Klinik Pratama & TPMD)',
    moduleKey: 'ANTREAN',
    moduleNumber: 4,
    moduleName: 'Antrean Online (MJKN)',
    env: 'tester',
    envLabel: 'Development / Tester',
    targetFaskes: 'FKTP (Klinik Pratama & TPMD)',
    description: 'Terintegrasi dengan aplikasi Mobile JKN untuk pendaftaran dan pemantauan antrean pasien di faskes.',
  },
  {
    value: 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp',
    name: 'Antrean FKTP Production (Live FKTP)',
    moduleKey: 'ANTREAN',
    moduleNumber: 4,
    moduleName: 'Antrean Online (MJKN)',
    env: 'production',
    envLabel: 'Production (Live)',
    targetFaskes: 'FKTP (Klinik Pratama & TPMD)',
    description: 'Terintegrasi dengan aplikasi Mobile JKN untuk pendaftaran dan pemantauan antrean pasien di faskes.',
  },
  {
    value: 'https://apijkn-dev.bpjs-kesehatan.go.id/antreanrs_dev',
    name: 'Antrean RS Dev / Tester (Rumah Sakit)',
    moduleKey: 'ANTREAN',
    moduleNumber: 4,
    moduleName: 'Antrean Online (MJKN)',
    env: 'tester',
    envLabel: 'Development / Tester',
    targetFaskes: 'FKRTL (Rumah Sakit)',
    description: 'Terintegrasi dengan aplikasi Mobile JKN untuk pendaftaran dan pemantauan antrean pasien di faskes.',
  },
  {
    value: 'https://apijkn.bpjs-kesehatan.go.id/antreanrs',
    name: 'Antrean RS Production (Live RS)',
    moduleKey: 'ANTREAN',
    moduleNumber: 4,
    moduleName: 'Antrean Online (MJKN)',
    env: 'production',
    envLabel: 'Production (Live)',
    targetFaskes: 'FKRTL (Rumah Sakit)',
    description: 'Terintegrasi dengan aplikasi Mobile JKN untuk pendaftaran dan pemantauan antrean pasien di faskes.',
  },
];

interface BridgingSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPcare?: () => void;
}

export const BridgingSettingsModal: React.FC<BridgingSettingsModalProps> = ({ isOpen, onClose, onOpenPcare }) => {
  if (!isOpen) return null;
  return <BridgingSettingsModalInner onClose={onClose} onOpenPcare={onOpenPcare} />;
};

const BridgingSettingsModalInner: React.FC<{
  onClose: () => void;
  onOpenPcare?: () => void;
}> = ({ onClose, onOpenPcare }) => {
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  useLockBodyScroll(true);

  const {
    bpjsConfig,
    updateBpjsConfig,
    testBridgingPing,
    bridgingLogs,
    autoUploadOnConnect,
    setAutoUploadOnConnect,
    isSyncingPending,
    pendingSyncSummary,
    lastBpjsSyncResult,
    syncPendingToBpjs,
    refreshPendingSyncStatus,
  } = useQueue();

  const [consIdPcare, setConsIdPcare] = useState(bpjsConfig.consIdPcare || bpjsConfig.consId || '24048');
  const [secretKeyPcare, setSecretKeyPcare] = useState(bpjsConfig.secretKeyPcare || '');
  const [userKeyPcare, setUserKeyPcare] = useState(bpjsConfig.userKeyPcare || '');
  const [consIdAntrol, setConsIdAntrol] = useState(bpjsConfig.consIdAntrol || bpjsConfig.consId || '24048');
  const [secretKeyAntrol, setSecretKeyAntrol] = useState(bpjsConfig.secretKeyAntrol || '');
  const [userKeyAntrol, setUserKeyAntrol] = useState(bpjsConfig.userKeyAntrol || bpjsConfig.userKey || '');
  const [kdFaskes, setKdFaskes] = useState(bpjsConfig.kdFaskes);
  const [namaFaskes, setNamaFaskes] = useState(bpjsConfig.namaFaskes);
  const [userPcareDev, setUserPcareDev] = useState(bpjsConfig.userPcareDev || '');
  const [passPcareDev, setPassPcareDev] = useState(bpjsConfig.passPcareDev || '');
  const [emailFaskes, setEmailFaskes] = useState(bpjsConfig.emailFaskes);
  const [environment, setEnvironment] = useState<'tester' | 'production'>(bpjsConfig.environment);
  const isOnline = bpjsConfig.isOnline === true;

  const [customBaseUrl, setCustomBaseUrl] = useState<string | null>(null);
  const baseUrl = customBaseUrl !== null ? customBaseUrl : (bpjsConfig.baseUrl || 'https://apijkn.bpjs-kesehatan.go.id/antreanfktp');
  const setBaseUrl = (val: string) => setCustomBaseUrl(val);

  const [isManualCustomInput, setIsManualCustomInput] = useState(false);

  const [activeTab, setActiveTab] = useState<'CREDENTIALS' | 'ALUR_ANTREAN' | 'WS_FKTP' | 'SANDBOX' | 'LOGS'>('CREDENTIALS');
  const [customWsDomain, setCustomWsDomain] = useState('https://kliniksombanmedika.id');
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [selectedEndpointDetail, setSelectedEndpointDetail] = useState<number | null>(null);
  const [isTestingPing, setIsTestingPing] = useState(false);
  const [isDownloadingExcel, setIsDownloadingExcel] = useState(false);
  const [pingResult, setPingResult] = useState<any>(null);
  const [sandboxService, setSandboxService] = useState<'antrol' | 'pcare'>('antrol');
  const [sandboxHeaders, setSandboxHeaders] = useState<Record<string, string> | null>(null);

  const buildEditableOverrides = () => ({
    consId: consIdAntrol || consIdPcare,
    consIdPcare,
    consIdAntrol,
    ...(secretKeyPcare.trim() ? { secretKeyPcare: secretKeyPcare.trim() } : {}),
    ...(userKeyPcare.trim() ? { userKeyPcare: userKeyPcare.trim() } : {}),
    ...(secretKeyAntrol.trim() ? { secretKey: secretKeyAntrol.trim(), secretKeyAntrol: secretKeyAntrol.trim() } : {}),
    ...(userKeyAntrol.trim() ? { userKey: userKeyAntrol.trim(), userKeyAntrol: userKeyAntrol.trim() } : {}),
    kdFaskes,
    namaFaskes,
    userPcareDev,
    ...(passPcareDev.trim() ? { passPcareDev: passPcareDev.trim() } : {}),
    emailFaskes,
    environment,
    baseUrl,
  });

  const handleSave = async () => {
    const nextCfg = buildEditableOverrides();
    updateBpjsConfig(nextCfg);
    setIsTestingPing(true);
    try {
      const res = await testBridgingPing(nextCfg);
      setPingResult(res);
      if (res?.success) {
        const uploadedCount = res.syncResult?.uploadedTotal || 0;
        const syncNote =
          uploadedCount > 0
            ? ` serta ${uploadedCount} data tertunda otomatis diunggah ke BPJS.`
            : '.';
        showSwalSuccess(
          `Konfigurasi tersimpan & koneksi BPJS aktif terhubung (${res.latencyMs} ms)${syncNote}`,
          'Konfigurasi & Koneksi Aktif'
        );
      } else {
        showSwalSuccess('Konfigurasi berhasil disimpan. Status koneksi BPJS: belum terhubung (cek detail Test Ping).', 'Konfigurasi Tersimpan');
      }
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleDownloadExcel = async () => {
    setIsDownloadingExcel(true);
    try {
      const ok = await exportWsFktpExcel({
        customBaseUrl: customWsDomain,
        namaFaskes,
        kdFaskes,
        devUser: userPcareDev,
        environment,
      });
      if (ok) {
        showSwalSuccess('File Excel resmi WS FKTP BPJS Kesehatan berhasil diunduh ke komputer Anda.', 'Download Berhasil');
      } else {
        showSwalError('Gagal memproses file Excel di browser.', 'Download Gagal');
      }
    } catch (err: any) {
      showSwalError('Terjadi kendala saat download Excel: ' + (err?.message || ''), 'Download Gagal');
    } finally {
      setIsDownloadingExcel(false);
    }
  };

  const handlePing = async () => {
    setIsTestingPing(true);
    setPingResult(null);
    try {
      const res = await testBridgingPing(buildEditableOverrides());
      setPingResult(res);
      if (res && res.success) {
        const matched = BPJS_BRIDGING_ENDPOINT_OPTIONS.find((o) => o.value === baseUrl);
        const modTitle = matched?.moduleName || 'Web Service BPJS';
        const uploadedCount = res.syncResult?.uploadedTotal || 0;
        const syncNote =
          uploadedCount > 0
            ? ` dan ${uploadedCount} data tertunda berhasil otomatis diunggah ke BPJS!`
            : '!';
        showSwalSuccess(
          `Koneksi ${modTitle} mode ${environment === 'tester' ? 'Development / Tester' : 'Production'} terhubung normal (${res.latencyMs} ms)${syncNote}`,
          'Ping Berhasil'
        );
      } else {
        showSwalError(res?.message || 'Gagal terhubung ke Web Service BPJS Kesehatan.', 'Ping BPJS Gagal');
      }
    } catch (e: any) {
      setPingResult({ success: false, isWhitelisted: false, message: e.message, error: e.message });
      showSwalError('Error: ' + e.message, 'Koneksi BPJS Gagal');
    } finally {
      setIsTestingPing(false);
    }
  };

  const handleManualSyncPending = async () => {
    const res = await syncPendingToBpjs(buildEditableOverrides(), { silent: false });
    if (!res.dbConnected) {
      showSwalError('Penyimpanan server belum aktif di pratinjau cloud ini. Uji pada server VPS faskes.', 'Penyimpanan Belum Siap');
    } else if (res.totalPendingBefore === 0) {
      showSwalSuccess('Semua antrean dan kunjungan pasien sudah tersinkron dengan server BPJS.', 'Tidak Ada Data Tertunda');
    } else if (res.uploadedTotal > 0) {
      showSwalSuccess(res.message, 'Upload Data Tertunda Berhasil');
    } else {
      showSwalError(res.message || 'Server BPJS belum dapat dijangkau untuk upload data tertunda.', 'Upload Tertunda');
    }
  };

  const handleGenerateSandboxSignature = async (svcOverride?: 'antrol' | 'pcare') => {
    const targetSvc = svcOverride || sandboxService;
    try {
      const res = await fetch('/api/bpjs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'generate_headers',
          service: targetSvc,
          ...buildEditableOverrides(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.headers) {
        setSandboxHeaders(json.headers);
        return;
      }
    } catch {
      // fallback below
    }
    const headers = await getBpjsHeaders(
      {
        ...bpjsConfig,
        ...buildEditableOverrides(),
      },
      targetSvc
    );
    setSandboxHeaders(headers);
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4 overflow-hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="bg-white rounded-2xl max-w-3xl lg:max-w-5xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200/90 relative max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Header */}
        <div className="flex items-start gap-3 mb-4 pr-9">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Konfigurasi Bridging Antrean Online BPJS (Mobile JKN & FKTP)
            </h2>
            <p className="text-xs text-slate-500">
              Integrasi Antrean 2 Arah, Kredensial Trustmark, 7 Task ID & 9 WS FKTP
            </p>
          </div>
        </div>

        {/* Tab Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/90 rounded-xl border border-slate-200/70 mb-4 text-xs font-semibold">
          <button
            onClick={() => setActiveTab('CREDENTIALS')}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'CREDENTIALS'
                ? 'bg-white text-emerald-900 shadow-xs ring-1 ring-slate-900/5'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kredensial & Base URL
          </button>
          <button
            onClick={() => setActiveTab('ALUR_ANTREAN')}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'ALUR_ANTREAN'
                ? 'bg-emerald-600 text-white shadow-xs font-bold'
                : 'text-slate-700 hover:text-slate-900 bg-emerald-50/60 border border-emerald-200/60'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>Alur Antrean & 7 Task ID</span>
          </button>
          <button
            onClick={() => setActiveTab('WS_FKTP')}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'WS_FKTP'
                ? 'bg-white text-emerald-900 shadow-xs ring-1 ring-slate-900/5'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>9 WS FKTP Excel (.xlsx)</span>
          </button>
          <button
            onClick={() => {
              setActiveTab('SANDBOX');
              handleGenerateSandboxSignature();
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'SANDBOX'
                ? 'bg-white text-emerald-900 shadow-xs ring-1 ring-slate-900/5'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Generator Header HMAC
          </button>
          <button
            onClick={() => setActiveTab('LOGS')}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'LOGS'
                ? 'bg-white text-emerald-900 shadow-xs ring-1 ring-slate-900/5'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Log Bridging ({bridgingLogs.length})
          </button>
        </div>

        {/* Tab 1: CREDENTIALS */}
        {activeTab === 'CREDENTIALS' && (
          <div className="space-y-4 overflow-y-auto pr-1 flex-1 text-xs">
            {/* Matriks 4 Modul Utama Bridging BPJS Kesehatan */}
            <div className="p-3.5 bg-slate-900 text-white rounded-2xl border border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 font-bold">
                    <ShieldCheck className="w-4 h-4" />
                  </span>
                  <div>
                    <h4 className="font-bold text-xs text-white">Status 4 Modul Utama Bridging BPJS Kesehatan</h4>
                    <p className="text-[10px] text-slate-400">Verifikasi kesesuaian modul sistem faskes tingkat pertama (FKTP Klinik Pratama)</p>
                  </div>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30">
                  FKTP: Klinik Pratama &amp; TPMD
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {/* 1. PCare */}
                <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-1.5 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[11px] text-emerald-400 flex items-center gap-1.5">
                        <Stethoscope className="w-3.5 h-3.5" />
                        1. PCare
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300">
                        AKTIF (FKTP)
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-300 leading-relaxed">
                      Pendaftaran, pemeriksaan medis, diagnosis ICD-10, dan rujukan pasien faskes pertama.
                    </p>
                  </div>
                  {onOpenPcare && (
                    <button
                      onClick={() => {
                        onClose();
                        onOpenPcare();
                      }}
                      className="w-full mt-1 py-1 px-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>Buka Modul PCare</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* 2. VClaim */}
                <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[11px] text-amber-400 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5" />
                      2. VClaim
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/20 text-amber-300">
                      KHUSUS RS
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-300 leading-relaxed">
                    Pembuatan SEP &amp; klaim INA-CBGs rumah sakit. <em>Tidak digunakan pada klinik FKTP.</em>
                  </p>
                </div>

                {/* 3. Aplicare */}
                <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700/80 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[11px] text-blue-400 flex items-center gap-1.5">
                      <BedDouble className="w-3.5 h-3.5" />
                      3. Aplicare
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-blue-500/20 text-blue-300">
                      RAWAT JALAN
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-300 leading-relaxed">
                    Ketersediaan tempat tidur kamar &amp; jadwal layanan. Siap bila klinik rawat inap.
                  </p>
                </div>

                {/* 4. Antrean Online (MJKN) */}
                <div className="p-2.5 rounded-xl bg-slate-800/80 border border-emerald-500/40 bg-emerald-950/20 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[11px] text-emerald-300 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5" />
                      4. Antrean MJKN
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500 text-slate-950">
                      100% TERHUBUNG
                    </span>
                  </div>
                  <p className="text-[10px] text-emerald-100/90 leading-relaxed">
                    Integrasi 9 WS-FKTP Mobile JKN, booking kuota real-time, dan transmisi 7 Task ID.
                  </p>
                </div>
              </div>
            </div>

            {/* Identitas Faskes & Mode Lingkungan */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nama Faskes</label>
                <input
                  type="text"
                  value={namaFaskes}
                  onChange={(e) => setNamaFaskes(e.target.value)}
                  className="w-full py-2 px-3 border border-slate-300 rounded-xl focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Kode Faskes (KD)</label>
                <input
                  type="text"
                  value={kdFaskes}
                  onChange={(e) => setKdFaskes(e.target.value)}
                  className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Email Faskes</label>
                <input
                  type="email"
                  value={emailFaskes}
                  onChange={(e) => setEmailFaskes(e.target.value)}
                  className="w-full py-2 px-3 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Lingkungan (Mode Koneksi)</label>
                <label className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-3 border border-slate-300 rounded-xl bg-slate-50/80 cursor-pointer select-none hover:border-emerald-500 transition-colors">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md transition-colors ${
                        environment === 'tester'
                          ? 'bg-amber-100 text-amber-800 border border-amber-300'
                          : 'text-slate-400'
                      }`}
                    >
                      DEV
                    </span>
                    <span className="text-slate-300 text-xs">/</span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md transition-colors ${
                        environment === 'production'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'text-slate-400'
                      }`}
                    >
                      PROD
                    </span>
                  </div>
                  <div className="relative inline-flex items-center shrink-0">
                    <input
                      type="checkbox"
                      role="switch"
                      aria-label="Pilih mode Development atau Production"
                      checked={environment === 'production'}
                      onChange={(e) => {
                        const newEnv: 'tester' | 'production' = e.target.checked ? 'production' : 'tester';
                        const nextCons = newEnv === 'production' ? '24048' : '11495';
                        setEnvironment(newEnv);
                        setBaseUrl(resolveBpjsBaseUrlForEnv(baseUrl, newEnv));
                        setConsIdPcare(nextCons);
                        setConsIdAntrol(nextCons);
                      }}
                      className="sr-only peer"
                    />
                    <span className="relative inline-flex h-6 w-11 items-center rounded-full bg-amber-500 transition-colors peer-checked:bg-emerald-600">
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                          environment === 'production' ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </span>
                  </div>
                </label>
              </div>
            </div>

            {/* Dual Service Credentials: 1. PCARE vs 2. ANTROL */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Pelayanan 1: PCARE */}
              <div className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-200/80">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                      <Stethoscope className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-900 text-xs">1. Kredensial Pelayanan PCARE</h4>
                      <p className="text-[10px] text-slate-600">Primary Care FKTP (Pendaftaran, Kunjungan, Rujukan)</p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono text-[10px] font-bold shrink-0">
                    PCARE
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Consumer ID (Cons ID PCare)</label>
                    <input
                      type="text"
                      value={consIdPcare}
                      onChange={(e) => setConsIdPcare(e.target.value)}
                      placeholder="Cons ID PCare..."
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Secret Key (PCare)</label>
                    <input
                      type="password"
                      value={secretKeyPcare}
                      onChange={(e) => setSecretKeyPcare(e.target.value)}
                      placeholder={
                        bpjsConfig.hasSecretKeyPcare || bpjsConfig.hasSecretKey
                          ? `Tersimpan di server (${bpjsConfig.secretKeyPcareMasked || bpjsConfig.secretKeyMasked || '••••'})`
                          : 'Masukkan Secret Key PCare...'
                      }
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white focus:border-emerald-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">User Key (PCare)</label>
                    <input
                      type="password"
                      value={userKeyPcare}
                      onChange={(e) => setUserKeyPcare(e.target.value)}
                      placeholder={
                        bpjsConfig.hasUserKeyPcare
                          ? `Tersimpan di server (${bpjsConfig.userKeyPcareMasked || '••••'})`
                          : 'Masukkan User Key PCare...'
                      }
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white focus:border-emerald-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Username PCare (Opsional)</label>
                      <input
                        type="text"
                        value={userPcareDev}
                        onChange={(e) => setUserPcareDev(e.target.value)}
                        placeholder="Username PCare FKTP..."
                        className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Password PCare (Opsional)</label>
                      <input
                        type="password"
                        value={passPcareDev}
                        onChange={(e) => setPassPcareDev(e.target.value)}
                        placeholder={
                          bpjsConfig.hasPassPcare
                            ? `Tersimpan (${bpjsConfig.passPcareMasked || '••••'})`
                            : 'Password PCare...'
                        }
                        className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Pelayanan 2: ANTROL */}
              <div className="p-4 rounded-2xl border border-teal-200 bg-teal-50/40 space-y-3 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-teal-200/80">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                        <Smartphone className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-900 text-xs">2. Kredensial Pelayanan ANTROL</h4>
                        <p className="text-[10px] text-slate-600">Antrean Online FKTP &amp; Mobile JKN (Task ID 1–7)</p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 border border-teal-200 font-mono text-[10px] font-bold shrink-0">
                      ANTROL
                    </span>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Consumer ID (Cons ID ANTROL)</label>
                    <input
                      type="text"
                      value={consIdAntrol}
                      onChange={(e) => setConsIdAntrol(e.target.value)}
                      placeholder="Cons ID ANTROL..."
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white focus:border-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Secret Key (ANTROL)</label>
                    <input
                      type="password"
                      value={secretKeyAntrol}
                      onChange={(e) => setSecretKeyAntrol(e.target.value)}
                      placeholder={
                        bpjsConfig.hasSecretKeyAntrol || bpjsConfig.hasSecretKey
                          ? `Tersimpan di server (${bpjsConfig.secretKeyAntrolMasked || bpjsConfig.secretKeyMasked || '••••'})`
                          : 'Masukkan Secret Key ANTROL...'
                      }
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white focus:border-teal-600"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">User Key (ANTROL)</label>
                    <input
                      type="password"
                      value={userKeyAntrol}
                      onChange={(e) => setUserKeyAntrol(e.target.value)}
                      placeholder={
                        bpjsConfig.hasUserKeyAntrol
                          ? `Tersimpan di server (${bpjsConfig.userKeyAntrolMasked || bpjsConfig.userKeyMasked || '••••'})`
                          : 'Masukkan User Key ANTROL...'
                      }
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono bg-white focus:border-teal-600"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/90 border border-teal-200/70 text-[10px] text-slate-600 leading-relaxed">
                  <strong className="text-teal-900">Pemisahan Header Otomatis:</strong> Pemanggilan endpoint{' '}
                  <span className="font-mono font-semibold text-emerald-700">PCare</span> dan{' '}
                  <span className="font-mono font-semibold text-teal-700">Antrean Online</span> otomatis menggunakan pasangan{' '}
                  <span className="font-mono">X-cons-id</span>, <span className="font-mono">X-signature</span>, dan{' '}
                  <span className="font-mono">user_key</span> masing-masing pelayanan.
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

              {/* Endpoint Base URL Select Option & Modul Info */}
              <div className="sm:col-span-2 space-y-2 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-4 h-4 text-emerald-600 shrink-0" />
                    <label className="block font-bold text-slate-900 text-xs">
                      Base URL Web Service BPJS (Select Option Modul API)
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const currentMatch = BPJS_BRIDGING_ENDPOINT_OPTIONS.find((o) => o.value === baseUrl);
                      return currentMatch ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold font-mono">
                          {currentMatch.moduleName}
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-bold font-mono">
                          URL Kustom
                        </span>
                      );
                    })()}
                    <button
                      type="button"
                      onClick={() => setIsManualCustomInput(!isManualCustomInput)}
                      className="text-[10px] text-slate-500 hover:text-emerald-700 underline cursor-pointer"
                    >
                      {isManualCustomInput ? 'Pilih Preset Dropdown' : 'Ketik Manual'}
                    </button>
                  </div>
                </div>

                {!isManualCustomInput ? (
                  <select
                    value={baseUrl}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__MANUAL__') {
                        setIsManualCustomInput(true);
                        return;
                      }
                      setBaseUrl(val);
                      const matched = BPJS_BRIDGING_ENDPOINT_OPTIONS.find((u) => u.value === val);
                      if (matched) {
                        setEnvironment(matched.env);
                      }
                    }}
                    className="w-full py-2.5 px-3 border border-slate-300 rounded-xl font-mono text-xs bg-white text-slate-900 font-semibold focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500 shadow-2xs cursor-pointer"
                  >
                    <optgroup label="1. PCare (Primary Care - FKTP: Puskesmas, Klinik, TPMD)">
                      {BPJS_BRIDGING_ENDPOINT_OPTIONS.filter((o) => o.moduleKey === 'PCARE').map((opt) => (
                        <option key={opt.value + opt.env} value={opt.value}>
                          [1. PCare] {opt.name} — {opt.value}
                        </option>
                      ))}
                    </optgroup>

                    <optgroup label="2. VClaim (Virtual Claim - Khusus Rumah Sakit)">
                      {BPJS_BRIDGING_ENDPOINT_OPTIONS.filter((o) => o.moduleKey === 'VCLAIM').map((opt) => (
                        <option key={opt.value + opt.env} value={opt.value}>
                          [2. VClaim] {opt.name} — {opt.value}
                        </option>
                      ))}
                    </optgroup>

                    <optgroup label="3. Aplicare (Ketersediaan Kamar & Jadwal Layanan)">
                      {BPJS_BRIDGING_ENDPOINT_OPTIONS.filter((o) => o.moduleKey === 'APLICARE').map((opt) => (
                        <option key={opt.value + opt.env} value={opt.value}>
                          [3. Aplicare] {opt.name} — {opt.value}
                        </option>
                      ))}
                    </optgroup>

                    <optgroup label="4. Antrean Online (Mobile JKN - MJKN)">
                      {BPJS_BRIDGING_ENDPOINT_OPTIONS.filter((o) => o.moduleKey === 'ANTREAN').map((opt) => (
                        <option key={opt.value + opt.env} value={opt.value}>
                          [4. Antrean MJKN] {opt.name} — {opt.value}
                        </option>
                      ))}
                    </optgroup>

                    {!BPJS_BRIDGING_ENDPOINT_OPTIONS.some((o) => o.value === baseUrl) && (
                      <option value={baseUrl}>URL Kustom: {baseUrl}</option>
                    )}
                    <option value="__MANUAL__">+ Ketik URL Kustom Lainnya...</option>
                  </select>
                ) : (
                  <div className="space-y-1">
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="https://apijkn-dev.bpjs-kesehatan.go.id/antreanfktp_dev"
                      className="w-full py-2 px-3 border border-slate-300 rounded-xl font-mono text-xs bg-white text-slate-900 focus:border-emerald-600 focus:ring-1 focus:ring-emerald-500 shadow-2xs"
                    />
                    <p className="text-[10px] text-slate-500">
                      Mode input manual aktif. Anda dapat mengetikkan URL proxy atau gateway kustom faskes.
                    </p>
                  </div>
                )}

                {/* Info Detail Modul Terpilih */}
                {(() => {
                  const currentMatch = BPJS_BRIDGING_ENDPOINT_OPTIONS.find((o) => o.value === baseUrl);
                  if (!currentMatch) {
                    return (
                      <div className="p-2.5 bg-white rounded-xl border border-slate-200 text-[11px] text-slate-600">
                        URL Bridging Kustom: <span className="font-mono font-bold text-slate-800">{baseUrl}</span>
                      </div>
                    );
                  }

                  return (
                    <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-1.5 font-bold text-xs text-slate-900">
                          {currentMatch.moduleKey === 'PCARE' && <Stethoscope className="w-4 h-4 text-emerald-600" />}
                          {currentMatch.moduleKey === 'VCLAIM' && <Building2 className="w-4 h-4 text-amber-600" />}
                          {currentMatch.moduleKey === 'APLICARE' && <BedDouble className="w-4 h-4 text-blue-600" />}
                          {currentMatch.moduleKey === 'ANTREAN' && <Smartphone className="w-4 h-4 text-emerald-600" />}
                          <span>Modul {currentMatch.moduleNumber}: {currentMatch.moduleName}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {currentMatch.targetFaskes}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            currentMatch.env === 'tester'
                              ? 'bg-amber-100 text-amber-900 border border-amber-200'
                              : 'bg-emerald-100 text-emerald-900 border border-emerald-200'
                          }`}>
                            {currentMatch.envLabel}
                          </span>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        <strong>Peruntukan Modul:</strong> {currentMatch.description}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] font-mono text-slate-500 border-t border-slate-100">
                        <span className="truncate flex-1 min-w-0 font-semibold text-slate-700 select-all">
                          {baseUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (typeof navigator !== 'undefined' && navigator.clipboard) {
                              navigator.clipboard.writeText(baseUrl);
                            }
                          }}
                          className="flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-sans font-semibold shrink-0 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Salin URL</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="block font-bold text-slate-700">Status Koneksi Bridging API BPJS (Otomatis dari Hasil Koneksi API)</label>
                <div
                  className={`w-full py-2.5 px-3.5 border rounded-xl font-bold text-xs flex flex-wrap items-center justify-between gap-2 ${
                    isOnline
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                      : 'bg-amber-50 border-amber-300 text-amber-800'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                    <span>
                      {isOnline
                        ? `Terhubung ke Server BPJS (isOnline = true · ${environment === 'production' ? 'Production' : 'Development'})`
                        : `Belum Terhubung ke Server BPJS (isOnline = false)`}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-white/80 border border-current/20">
                    {isOnline ? 'ACTIVE_BRIDGED' : 'DISCONNECTED'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Status ini otomatis mengikuti hasil uji koneksi aktual ke endpoint Web Service BPJS Kesehatan. Klik <strong>Test Ping Bridging</strong> di bawah untuk memverifikasi koneksi secara langsung.
                </p>
              </div>
            </div>

            {/* Test Ping Handshake */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-bold text-slate-900">Uji Koneksi Server BPJS Bridging</span>
                </div>
                <button
                  onClick={handlePing}
                  disabled={isTestingPing}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isTestingPing ? 'animate-spin' : ''}`} />
                  <span>{isTestingPing ? 'Menguji Koneksi...' : 'Test Ping Bridging'}</span>
                </button>
              </div>

              {pingResult && (
                <div className="mt-3 p-3 bg-white rounded-xl border border-slate-200 font-mono text-[11px] text-slate-700 space-y-2">
                  {pingResult.success ? (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-emerald-700 mb-1">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Status: 200 OK (Terhubung Live · isOnline = true)</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            environment === 'tester' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {environment === 'tester' ? 'Mode: Development / Tester' : 'Mode: Production'}
                          </span>
                          <span>Latensi: {pingResult.latencyMs} ms</span>
                        </div>
                      </div>
                      <p className="text-slate-600 font-sans text-xs">
                        {pingResult.message}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-red-700 mb-1">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Kode {pingResult.details?.bpjsMetaCode || pingResult.details?.httpStatus || 503} ·{' '}
                            {pingResult.details?.isWhitelisted
                              ? 'IP Tembus BPJS, Kredensial/Service Ditolak'
                              : 'Gagal Terhubung'}{' '}
                            (isOnline = false)
                          </span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            environment === 'tester' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {environment === 'tester' ? 'Mode: Development / Tester' : 'Mode: Production'}
                          </span>
                          <span>{pingResult.latencyMs ? `${pingResult.latencyMs} ms` : ''}</span>
                        </div>
                      </div>
                      <p className="text-red-700 text-xs font-sans mt-1">
                        {pingResult.message || 'Gagal menghubungi server BPJS Kesehatan.'}
                      </p>
                      {!pingResult.details?.isWhitelisted && (
                        <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 font-sans text-[11px] space-y-1">
                          <p className="font-bold">
                            Kenapa gagal meski domain sudah di-whitelist BPJS?
                          </p>
                          {pingResult.details?.serverOutboundIp && (
                            <p className="font-mono text-[10.5px] bg-white/80 px-2 py-1 rounded border border-amber-200">
                              IP Outbound Server Terdeteksi: <strong>{pingResult.details.serverOutboundIp}</strong>
                            </p>
                          )}
                          <ul className="list-disc pl-4 space-y-0.5 text-[10.5px]">
                            <li>
                              <strong>Whitelist Domain (WS FKTP)</strong> hanya membuka jalur masuk dari BPJS/Mobile JKN ke server klinik.
                            </li>
                            <li>
                              <strong>Akses Keluar ke apijkn.bpjs-kesehatan.go.id</strong> dicek berdasarkan <strong>IP Publik IPv4 Server</strong>, bukan domain — dan firewall BPJS umumnya memblokir IP VPS luar negeri maupun IP Cloud Run.
                            </li>
                            <li>
                              Pastikan tim IT/BPJS Cabang me-whitelist <strong>IP Publik IPv4 Server Indonesia</strong> tempat aplikasi dijalankan untuk layanan <strong>PCare &amp; Antrean FKTP Production</strong>.
                            </li>
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Standard BPJS Server JSON Callback View */}
                  <div className="pt-2 border-t border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 mb-1 font-sans">
                      <span className="font-bold text-slate-700">Response Callback Server BPJS (Standar JSON):</span>
                      <span className="font-mono text-[9px] text-slate-400 break-all">
                        Endpoint: {pingResult.details?.endpointTested || baseUrl}
                      </span>
                    </div>
                    <pre className="bg-slate-900 text-slate-100 p-2.5 rounded-xl text-[10px] font-mono overflow-x-auto max-h-40 select-all">
                      {JSON.stringify(
                        pingResult.raw || {
                          response: {
                            faskes: namaFaskes || '-',
                            kdFaskes: kdFaskes || '-',
                            environment: environment === 'tester' ? 'development' : 'production',
                            status: pingResult.success ? 'ACTIVE_BRIDGED' : 'DISCONNECTED',
                            isConnected: Boolean(pingResult.success),
                          },
                          metadata: {
                            code: pingResult.success ? 200 : 503,
                            message: pingResult.message || 'Tidak terhubung',
                          },
                        },
                        null,
                        2
                      )}
                    </pre>
                  </div>
                </div>
              )}
            </div>

            {/* Auto-Upload & Sinkronisasi Data Tertunda ke BPJS */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    <UploadCloud className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-bold text-slate-900 text-xs">
                      Auto-Upload &amp; Sinkronisasi Data Tertunda ke BPJS
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                      Antrean pasien dan kunjungan/rujukan PCare yang tercatat saat API BPJS sedang terputus akan diunggah otomatis begitu koneksi bridging BPJS terhubung kembali.
                    </p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer select-none shrink-0">
                  <span className="text-[11px] font-semibold text-slate-700">Auto-Upload Saat Terkoneksi</span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label="Aktifkan Auto-Upload Data Tertunda Saat API BPJS Terkoneksi"
                    checked={autoUploadOnConnect}
                    onChange={(e) => setAutoUploadOnConnect(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-slate-300 transition-colors peer-checked:bg-emerald-600">
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        autoUploadOnConnect ? 'translate-x-[18px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-600 font-medium">Antrean Belum Terkirim</span>
                  <span className={`font-mono font-bold px-2 py-0.5 rounded-md ${
                    pendingSyncSummary.pendingQueuesCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                  }`}>
                    {pendingSyncSummary.pendingQueuesCount}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-600 font-medium">Kunjungan/Rujukan PCare</span>
                  <span className={`font-mono font-bold px-2 py-0.5 rounded-md ${
                    pendingSyncSummary.pendingVisitsCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                  }`}>
                    {pendingSyncSummary.pendingVisitsCount}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-600 font-medium">Total Data Tertunda</span>
                  <span className={`font-mono font-bold px-2 py-0.5 rounded-md ${
                    pendingSyncSummary.totalPending > 0 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                  }`}>
                    {pendingSyncSummary.totalPending}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => refreshPendingSyncStatus()}
                  disabled={isSyncingPending}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Cek Antrean Tertunda</span>
                </button>

                <button
                  type="button"
                  onClick={handleManualSyncPending}
                  disabled={isSyncingPending}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <UploadCloud className={`w-3.5 h-3.5 ${isSyncingPending ? 'animate-bounce' : ''}`} />
                  <span>
                    {isSyncingPending
                      ? 'Mengunggah ke BPJS...'
                      : pendingSyncSummary.totalPending > 0
                      ? `Upload ${pendingSyncSummary.totalPending} Data Tertunda Sekarang`
                      : 'Upload / Sinkronkan Sekarang'}
                  </span>
                </button>
              </div>

              {lastBpjsSyncResult && (
                <div className={`p-3 rounded-xl border text-[11px] space-y-2 ${
                  lastBpjsSyncResult.uploadedTotal > 0
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                    : lastBpjsSyncResult.failedTotal > 0
                    ? 'bg-amber-50/80 border-amber-200 text-amber-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>{lastBpjsSyncResult.message}</span>
                    {lastBpjsSyncResult.syncedAt && (
                      <span className="font-mono text-[10px] opacity-75">
                        {new Date(lastBpjsSyncResult.syncedAt).toLocaleTimeString('id-ID')}
                      </span>
                    )}
                  </div>
                  {lastBpjsSyncResult.results.length > 0 && (
                    <div className="max-h-36 overflow-y-auto divide-y divide-black/5 bg-white/80 rounded-lg border border-black/10">
                      {lastBpjsSyncResult.results.map((item, idx) => (
                        <div key={`${item.type}-${item.id}-${idx}`} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] font-bold mr-1.5 text-slate-500">[{item.type}]</span>
                            <span className="font-semibold text-slate-800 truncate">{item.label}</span>
                            <span className="block text-[10px] text-slate-500 truncate">{item.message}</span>
                          </div>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                            item.status === 'UPLOADED' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                          }`}>
                            {item.status === 'UPLOADED' ? 'TERKIRIM' : 'TERTUNDA'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab: ALUR ANTREAN ONLINE & 7 TASK ID */}
        {activeTab === 'ALUR_ANTREAN' && (
          <div className="space-y-4 overflow-y-auto pr-1 flex-1 text-xs">
            {/* Banner Arsitektur Antrean Online FKTP & PCare */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-950 via-teal-900 to-slate-900 text-white shadow-sm border border-emerald-800/40">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 shrink-0">
                  <Zap className="w-5 h-5 text-emerald-400" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 font-bold text-[10px] uppercase tracking-wider">
                      Arsitektur Bridging FKTP
                    </span>
                    <span className="text-emerald-300 text-xs font-mono">Mobile JKN v2.0</span>
                  </div>
                  <h3 className="text-base font-bold text-white">
                    Alur Antrean Online FKTP (Mobile JKN) &amp; 7 Task ID
                  </h3>
                  <p className="text-xs text-emerald-100/80 leading-relaxed">
                    Klinik Pratama &amp; Dokter Praktik Mandiri (FKTP) menggunakan integrasi <strong>Antrean Online FKTP (Mobile JKN)</strong> dan <strong>PCare</strong> untuk pelayanan pasien faskes tingkat pertama secara terpadu.
                  </p>
                </div>
              </div>

              {/* 3 Komponen Inti Bridging FKTP */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mt-3 pt-3 border-t border-emerald-700/40 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white/10 backdrop-blur-xs border border-white/10">
                  <div className="font-bold text-emerald-300 flex items-center gap-1.5 mb-1">
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Antrean Online (Mobile JKN)</span>
                  </div>
                  <p className="text-emerald-100/90 text-[10.5px] leading-relaxed">
                    Wajib di FKTP. Pasien mengambil antrean via Mobile JKN dan sistem klinik mengirim waktu layanan (7 Task ID).
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-white/10 backdrop-blur-xs border border-white/10">
                  <div className="font-bold text-teal-300 flex items-center gap-1.5 mb-1">
                    <Layers className="w-3.5 h-3.5" />
                    <span>PCare (Primary Care)</span>
                  </div>
                  <p className="text-teal-100/90 text-[10.5px] leading-relaxed">
                    Wajib di FKTP. Rekam medis, diagnosa ICD-10, tindakan klinis, dan rujukan peserta BPJS ke faskes rujukan.
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-white/10 backdrop-blur-xs border border-white/10">
                  <div className="font-bold text-sky-300 flex items-center gap-1.5 mb-1">
                    <Server className="w-3.5 h-3.5" />
                    <span>9 WS FKTP BPJS (WS Antrean)</span>
                  </div>
                  <p className="text-sky-100/90 text-[10.5px] leading-relaxed">
                    9 Endpoint web service faskes untuk melayani permintaan kuota, jadwal poli, dan booking antrean dari Mobile JKN.
                  </p>
                </div>
              </div>
            </div>

            {/* Skema 2 Arah Antrean Online */}
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-3">
              <h4 className="font-bold text-slate-900 text-xs flex items-center gap-2">
                <ArrowRight className="w-4 h-4 text-emerald-600" />
                <span>Bagaimana Antrean Online 2 Arah Bekerja di {namaFaskes || 'Faskes'}?</span>
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                {/* Arah 1: BPJS -> Faskes */}
                <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center text-[10px]">1</span>
                      Arah Masuk: Dari Mobile JKN ke Klinik
                    </span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-200 text-emerald-900">Inbound (9 WS FKTP)</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed text-[11px]">
                    Ketika pasien membuka aplikasi <strong>Mobile JKN</strong> di smartphone dan memilih <strong>{namaFaskes || 'Faskes'}</strong>:
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 text-[10.5px]">
                    <li>Server BPJS memanggil <code>/api/antrean/status</code> untuk melihat sisa kuota poli.</li>
                    <li>Pasien klik <em>Ambil Antrean</em>, BPJS memanggil <code>/api/antrean/ambil</code> ke server klinik.</li>
                    <li>Sistem klinik menerbitkan kode booking otomatis dan mengembalikan estimasi jam dilayani.</li>
                  </ul>
                </div>

                {/* Arah 2: Faskes -> BPJS */}
                <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 flex items-center gap-1.5">
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white font-bold flex items-center justify-center text-[10px]">2</span>
                      Arah Keluar: Dari Klinik ke Server BPJS
                    </span>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-blue-200 text-blue-900">Outbound (7 Task ID)</span>
                  </div>
                  <p className="text-slate-700 leading-relaxed text-[11px]">
                    Setiap pasien berobat di klinik dan petugas mengoperasikan sistem antrean:
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-slate-600 text-[10.5px]">
                    <li>Pasien check-in di <strong>Kios Mandiri</strong> &rarr; Sistem kirim <strong>Task 1</strong>.</li>
                    <li>Petugas loket memanggil pasien &rarr; Sistem kirim <strong>Task 2 &amp; 3</strong>.</li>
                    <li>Dokter memanggil di ruang periksa &rarr; Sistem kirim <strong>Task 4 &amp; 5</strong>.</li>
                    <li>Farmasi meracik dan menyerahkan obat &rarr; Sistem kirim <strong>Task 6 &amp; 7</strong>.</li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Visualisasi 7 Task ID Resmi BPJS Kesehatan */}
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-emerald-600" />
                  <h4 className="font-bold text-slate-900 text-xs">
                    7 Tahapan Waktu Antrean (Task ID 1 s/d 7) BPJS Kesehatan
                  </h4>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">Endpoint: /antrean/updatewaktu</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
                {/* Task 1 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-emerald-700 text-[11px]">Task 1</span>
                      <span className="text-[9px] px-1 bg-emerald-100 text-emerald-800 rounded font-bold">Kios</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Check-in / Ambil Tiket</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Pasien datang ke faskes dan check-in di Kios Mandiri atau ambil nomor antrean.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Waktu Tunggu Admisi
                  </div>
                </div>

                {/* Task 2 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-blue-700 text-[11px]">Task 2</span>
                      <span className="text-[9px] px-1 bg-blue-100 text-blue-800 rounded font-bold">Loket</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Panggil Admisi</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Petugas pendaftaran menekan tombol panggil nomor antrean admisi di loket.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Mulai Layanan Admisi
                  </div>
                </div>

                {/* Task 3 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-blue-700 text-[11px]">Task 3</span>
                      <span className="text-[9px] px-1 bg-blue-100 text-blue-800 rounded font-bold">Loket</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Selesai Admisi</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Petugas selesai verifikasi berkas BPJS dan mengarahkan pasien ke ruang tunggu Poli.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Selesai Layanan Admisi
                  </div>
                </div>

                {/* Task 4 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-teal-700 text-[11px]">Task 4</span>
                      <span className="text-[9px] px-1 bg-teal-100 text-teal-800 rounded font-bold">Poli</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Panggil Poli</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Dokter/perawat memanggil nomor antrean pasien ke dalam ruang periksa poli.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Waktu Tunggu Dokter
                  </div>
                </div>

                {/* Task 5 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-teal-700 text-[11px]">Task 5</span>
                      <span className="text-[9px] px-1 bg-teal-100 text-teal-800 rounded font-bold">Poli</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Selesai Poli</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Pemeriksaan dokter selesai, input rekam medis &amp; resep obat diterbitkan.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Selesai Layanan Poli
                  </div>
                </div>

                {/* Task 6 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-indigo-700 text-[11px]">Task 6</span>
                      <span className="text-[9px] px-1 bg-indigo-100 text-indigo-800 rounded font-bold">Farmasi</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Mulai Farmasi</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Resep diterima apoteker dan obat mulai disiapkan atau diracik di instalasi farmasi.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Waktu Tunggu Obat
                  </div>
                </div>

                {/* Task 7 */}
                <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono font-bold text-indigo-700 text-[11px]">Task 7</span>
                      <span className="text-[9px] px-1 bg-indigo-100 text-indigo-800 rounded font-bold">Farmasi</span>
                    </div>
                    <strong className="block text-slate-900 text-[11px] font-bold">Selesai Farmasi</strong>
                    <p className="text-[10px] text-slate-500 mt-1">
                      Obat diserahkan ke pasien dengan edukasi aturan pakai. Pasien selesai berobat.
                    </p>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-slate-200 text-[9px] font-mono text-slate-400">
                    Selesai Layanan Faskes
                  </div>
                </div>
              </div>

              {/* Status Otomatis di Sistem */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-slate-700">
                    Semua Task ID di atas <strong>terpicu secara otomatis</strong> saat tombol di Kios Mandiri, Loket, Poli, atau Farmasi ditekan oleh petugas.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('WS_FKTP')}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  Lihat 9 Endpoint WS FKTP &rarr;
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: WS FKTP PRODUCTION & EXCEL SPREADSHEET */}
        {activeTab === 'WS_FKTP' && (
          <div className="space-y-4 overflow-y-auto pr-1 flex-1 text-xs">
            {/* Top Summary Banner */}
            <div className="bg-gradient-to-r from-emerald-900 to-teal-900 text-white rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-emerald-700/50">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/30 text-emerald-300 font-bold text-[10px] uppercase tracking-wider">
                      Format Resmi BPJS
                    </span>
                    <span className="text-emerald-300 text-xs font-mono">Antrean Online Versi 2</span>
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold text-white mt-1">
                    URL WS FKTP {environment === 'production' ? 'Production' : 'Development / Tester'} Bridging Antrean Online Versi 2
                  </h3>
                  <p className="text-xs text-emerald-100/80 mt-0.5">
                    Data 9 endpoint dan metode web service resmi BPJS Kesehatan ({environment === 'production' ? 'Production / Live' : 'Development / Tester Trustmark'})
                  </p>
                </div>

                {/* Direct Excel Download Action */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={handleDownloadExcel}
                    disabled={isDownloadingExcel}
                    className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold rounded-xl text-xs shadow-md transition-all cursor-pointer disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-slate-950" />
                    <span>{isDownloadingExcel ? 'Menyiapkan...' : 'Download File Excel (.xlsx)'}</span>
                    <Download className="w-3.5 h-3.5 ml-0.5" />
                  </button>
                </div>
              </div>

              {/* Faskes Production Metadata Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 text-[11px]">
                <div className="bg-white/10 backdrop-blur-xs p-2.5 rounded-xl border border-white/10">
                  <span className="text-emerald-200 block text-[10px]">Faskes:</span>
                  <strong className="text-white block font-semibold truncate">{namaFaskes || '-'}</strong>
                  <span className="font-mono text-emerald-300">{kdFaskes || '-'}</span>
                </div>
                <div className="bg-white/10 backdrop-blur-xs p-2.5 rounded-xl border border-white/10">
                  <span className="text-emerald-200 block text-[10px]">Mode Server:</span>
                  <strong className="text-white block font-semibold">{environment === 'production' ? 'Production' : 'Tester / Dev'}</strong>
                  <span className="text-emerald-300">Live API</span>
                </div>
                <div className="bg-white/10 backdrop-blur-xs p-2.5 rounded-xl border border-white/10">
                  <span className="text-emerald-200 block text-[10px]">Penyimpanan Data:</span>
                  <strong className="text-white block font-semibold">Server Terpusat</strong>
                  <span className="text-emerald-300">Terhubung</span>
                </div>
                <div className="bg-white/10 backdrop-blur-xs p-2.5 rounded-xl border border-white/10">
                  <span className="text-emerald-200 block text-[10px]">User Bridging:</span>
                  <div className="flex items-center gap-2 font-mono text-emerald-300">
                    <span>User: <strong className="text-white">{userPcareDev || '-'}</strong></span>
                  </div>
                </div>
              </div>
            </div>

            {/* Domain Configuration & Switcher */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="block font-bold text-slate-800 text-xs">
                    URL Base / Domain Aplikasi Web Service:
                  </label>
                  <span className="text-[11px] text-emerald-700 font-medium">
                    Sesuai URL aplikasi yang sedang berjalan
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px]">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                    <input
                      type="text"
                      value={customWsDomain}
                      onChange={(e) => setCustomWsDomain(e.target.value)}
                      placeholder="https://kliniksombanmedika.id"
                      className="w-full pl-8 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomWsDomain('https://kliniksombanmedika.id')}
                    className="px-3 py-2 border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 rounded-xl text-emerald-900 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                  >
                    kliniksombanmedika.id
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomWsDomain(typeof window !== 'undefined' ? window.location.origin : 'https://kliniksombanmedika.id')}
                    className="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-100 rounded-xl text-slate-700 text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                    title="Gunakan origin / domain tempat aplikasi berjalan sekarang"
                  >
                    Gunakan URL Aplikasi
                  </button>
                </div>
              </div>

              {/* Direct Excel Download Button */}
              <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-2 sm:pt-0 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  className="text-emerald-700 hover:text-emerald-800 font-bold underline flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Unduh File Excel (.xlsx)
                </button>
              </div>
            </div>

            {/* Excel Table Visual Representation (Matching BPJS Image 2 exactly) */}
            <div className="border border-slate-300 rounded-2xl overflow-hidden shadow-2xs bg-white">
              <div className="p-3 bg-slate-100 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-bold text-slate-800 text-xs">
                    Pratinjau Format Dokumen BPJS (9 Metode Resmi)
                  </span>
                </div>
                <span className="text-[11px] text-slate-500">
                  Total: {WS_FKTP_ENDPOINTS.length} Endpoint
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-50 text-slate-700 font-bold border-b border-slate-300">
                      <th className="py-2.5 px-3 border-r border-slate-300 w-10 text-center">No</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 w-24">Kode FKTP</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 min-w-[140px]">Nama FKTP</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 min-w-[140px]">Nama PIC FKTP</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 min-w-[110px]">No HP PIC</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 min-w-[140px]">Vendor Pengembang</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 w-24">Kepwil</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 w-28">Kantor Cabang</th>
                      <th className="py-2.5 px-3 border-r border-slate-300 min-w-[140px] bg-emerald-50/80 text-emerald-900 font-extrabold">
                        Jenis Method
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-300 min-w-[280px] bg-emerald-50/80 text-emerald-900 font-extrabold">
                        URL WS FKTP {environment === 'production' ? 'Production' : 'Development'}
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-300 w-28">
                        User {environment === 'production' ? 'Production' : 'Development'}
                      </th>
                      <th className="py-2.5 px-3 w-32">
                        Password {environment === 'production' ? 'Production' : 'Development'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {WS_FKTP_ENDPOINTS.map((endpoint, index) => {
                      const fullUrl = `${customWsDomain.replace(/\/$/, '')}${endpoint.path}`;
                      const isFirst = index === 0;

                      return (
                        <tr
                          key={endpoint.no}
                          className="hover:bg-emerald-50/40 transition-colors group cursor-pointer"
                          onClick={() => setSelectedEndpointDetail(selectedEndpointDetail === endpoint.no ? null : endpoint.no)}
                        >
                          {/* Merged Columns Representation */}
                          {isFirst && (
                            <>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-2 border-r border-slate-300 text-center font-bold text-slate-800 bg-slate-50/50 align-top"
                              >
                                1
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-mono font-bold text-slate-800 bg-slate-50/50 align-top"
                              >
                                {kdFaskes || '-'}
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-bold text-slate-900 bg-slate-50/50 align-top"
                              >
                                {namaFaskes || '-'}
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-medium text-slate-800 bg-slate-50/50 align-top"
                              >
                                -
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-mono text-slate-800 bg-slate-50/50 align-top"
                              >
                                -
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-medium text-slate-800 bg-slate-50/50 align-top"
                              >
                                {namaFaskes || '-'}
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 text-slate-800 bg-slate-50/50 align-top"
                              >
                                -
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-semibold text-slate-800 bg-slate-50/50 align-top"
                              >
                                -
                              </td>
                            </>
                          )}

                          {/* Dynamic Row Columns */}
                          <td className="py-2.5 px-3 border-r border-slate-300 font-bold text-slate-900 bg-white">
                            <div className="flex items-center justify-between gap-1">
                              <span>{endpoint.jenisMethod}</span>
                              <span
                                className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${
                                  endpoint.httpMethod === 'GET'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {endpoint.httpMethod}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-300 font-mono text-[11px] text-emerald-800 bg-white">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate select-all">{fullUrl}</span>
                              <button
                                type="button"
                                title="Salin URL"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigator.clipboard.writeText(fullUrl);
                                  setCopiedIndex(endpoint.no);
                                  setTimeout(() => setCopiedIndex(null), 1800);
                                }}
                                className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                              >
                                {copiedIndex === endpoint.no ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>

                          {/* Merged Credentials Columns Representation */}
                          {isFirst && (
                            <>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 border-r border-slate-300 font-mono font-bold text-slate-800 bg-slate-50/50 align-top"
                              >
                                {userPcareDev || '-'}
                              </td>
                              <td
                                rowSpan={WS_FKTP_ENDPOINTS.length}
                                className="py-3 px-3 font-mono font-bold text-slate-800 bg-slate-50/50 align-top"
                              >
                                ******
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Detailed Technical Guide for Selected Endpoint */}
            <div className="space-y-3 pt-2">
              <h4 className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                <FileCode className="w-4 h-4 text-emerald-700" />
                <span>Rincian Teknis Endpoint Web Service BPJS</span>
              </h4>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {WS_FKTP_ENDPOINTS.map((endpoint) => {
                  const fullUrl = `${customWsDomain.replace(/\/$/, '')}${endpoint.path}`;

                  return (
                    <div
                      key={endpoint.no}
                      className="p-3.5 rounded-2xl border bg-white border-slate-200"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px] flex items-center justify-center font-bold">
                            {endpoint.no}
                          </span>
                          {endpoint.jenisMethod}
                        </span>
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-mono font-bold ${
                            endpoint.httpMethod === 'GET'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {endpoint.httpMethod}
                        </span>
                      </div>

                      <p className="font-mono text-[10px] text-emerald-800 truncate mb-2">
                        {fullUrl}
                      </p>

                      <p className="text-[11px] text-slate-600 mb-2">
                        {endpoint.description}
                      </p>

                      <div className="text-[10px] text-slate-500 bg-slate-50 p-2 rounded-xl border border-slate-200/80">
                        <strong className="text-slate-700 block">Header Autentikasi:</strong>
                        <span className="font-mono text-slate-600">
                          X-cons-id, X-timestamp, X-signature, user_key
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: SANDBOX HEADER GENERATOR */}
        {activeTab === 'SANDBOX' && (
          <div className="space-y-4 overflow-y-auto pr-1 flex-1 text-xs">
            <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 font-mono space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="text-emerald-400 font-bold">Standard Header HTTP BPJS Bridging:</span>
                  <div className="inline-flex rounded-lg bg-slate-800 p-0.5 border border-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        setSandboxService('antrol');
                        handleGenerateSandboxSignature('antrol');
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                        sandboxService === 'antrol' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      ANTROL
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSandboxService('pcare');
                        handleGenerateSandboxSignature('pcare');
                      }}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                        sandboxService === 'pcare' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      PCARE
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleGenerateSandboxSignature()}
                  className="text-xs text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Generate Ulang
                </button>
              </div>

              {sandboxHeaders && (
                <div className="space-y-2 text-[11px]">
                  <div>
                    <span className="text-slate-400">X-cons-id: </span>
                    <span className="text-amber-400 font-bold">{sandboxHeaders['X-cons-id']}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">X-timestamp: </span>
                    <span className="text-teal-400 font-bold">{sandboxHeaders['X-timestamp']}</span>
                    <span className="text-slate-500 text-[10px] ml-2">(UTC Epoch Seconds)</span>
                  </div>
                  <div className="break-all">
                    <span className="text-slate-400">X-signature: </span>
                    <span className="text-emerald-400 font-bold">{sandboxHeaders['X-signature']}</span>
                  </div>
                  <div className="break-all">
                    <span className="text-slate-400">user_key: </span>
                    <span className="text-indigo-400 font-bold">{sandboxHeaders['user_key']}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-600 text-[11px] leading-relaxed">
              <strong>Keterangan Formula Signature:</strong>
              <p className="font-mono mt-1 text-slate-700 bg-white p-2 rounded border border-slate-200">
                Signature = Base64( HMAC-SHA256( ConsID + &quot;&amp;&quot; + Timestamp, SecretKey ) )
              </p>
              <p className="mt-1">
                Header ini secara otomatis disematkan pada setiap request API pendaftaran antrean (Task 1 s/d 7).
              </p>
            </div>
          </div>
        )}

        {/* Tab 3: BRIDGING LOGS */}
        {activeTab === 'LOGS' && (
          <div className="overflow-y-auto pr-1 flex-1 text-xs divide-y divide-slate-100">
            {bridgingLogs.length === 0 ? (
              <p className="py-8 text-center text-slate-400">Belum ada riwayat transaksi bridging.</p>
            ) : (
              bridgingLogs.map((log) => (
                <div key={log.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-emerald-700 font-mono">[{log.method}]</span>
                      <span className="font-semibold text-slate-900">{log.endpoint}</span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {new Date(log.timestamp).toLocaleTimeString('id-ID')} · {log.durationMs}ms
                    </span>
                  </div>
                  <div className="p-2 bg-slate-50 rounded-lg font-mono text-[10px] text-slate-600 truncate">
                    Payload: {JSON.stringify(log.requestPayload || log.responsePayload)}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-5 pt-4 border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2">
          <button
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Tutup
          </button>
          {activeTab === 'CREDENTIALS' && (
            <button
              onClick={handleSave}
              className="w-full sm:w-auto px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition-colors cursor-pointer"
            >
              Simpan Perubahan
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (!mounted || typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
};
