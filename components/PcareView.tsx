'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useQueue } from '@/lib/queue-context';
import { showSwalSuccess, showSwalInfo, showSwalError } from '@/lib/swal';
import { INDONESIA_PROVINCES, ReferralHospital } from '@/lib/indonesia-hospitals';
import { SearchableHospitalSelect } from '@/components/SearchableHospitalSelect';
import {
  Stethoscope,
  Activity,
  HeartPulse,
  UserCheck,
  FileText,
  Search,
  CheckCircle2,
  Settings,
  Printer,
  Building2,
  ShieldCheck,
  Send,
  RefreshCw,
  PlusCircle,
  ArrowRight,
  ClipboardList,
  Pill,
  Users,
  Database,
  AlertCircle,
  X,
  UploadCloud,
} from 'lucide-react';

// Referensi Kode Diagnosa ICD-10 Standar FKTP (PCare BPJS)
const POPULAR_ICD10 = [
  { code: 'I10', name: 'Essential (primary) hypertension (Hipertensi Esensial)' },
  { code: 'J00', name: 'Acute nasopharyngitis [common cold] (ISPA / Batuk Pilek)' },
  { code: 'K29.7', name: 'Gastritis, unspecified (Maag / Radang Lambung)' },
  { code: 'E11.9', name: 'Type 2 diabetes mellitus without complications (Diabetes Tipe 2)' },
  { code: 'A09', name: 'Infectious gastroenteritis and colitis, unspecified (Diare Akut)' },
  { code: 'J02.9', name: 'Acute pharyngitis, unspecified (Faringitis Akut)' },
  { code: 'M54.5', name: 'Low back pain (Nyeri Punggung Bawah)' },
  { code: 'R50.9', name: 'Fever, unspecified (Demam / Febris)' },
  { code: 'K30', name: 'Dyspepsia (Dispepsia / Gangguan Lambung)' },
  { code: 'H10.9', name: 'Conjunctivitis, unspecified (Konjungtivitis / Sakit Mata)' },
  { code: 'L20.9', name: 'Atopic dermatitis, unspecified (Dermatitis / Alergi Kulit)' },
  { code: 'J06.9', name: 'Acute upper respiratory infection, unspecified (ISPA Akut)' },
  { code: 'M79.1', name: 'Myalgia (Nyeri Otot / Pegal-pegal)' },
  { code: 'K02.9', name: 'Dental caries, unspecified (Karies Gigi / Gigi Berlubang)' },
];

// Referensi Kode Poli Spesialis Tujuan Rujukan (PCare BPJS)
const SPECIALIST_POLIS = [
  { kode: 'INT', nama: 'Spesialis Penyakit Dalam (Internis)' },
  { kode: 'JAN', nama: 'Spesialis Jantung & Pembuluh Darah' },
  { kode: 'MAT', nama: 'Spesialis Mata' },
  { kode: 'SAR', nama: 'Spesialis Saraf (Neurologi)' },
  { kode: 'BED', nama: 'Spesialis Bedah Umum' },
  { kode: 'ANA', nama: 'Spesialis Anak (Pediatri)' },
  { kode: 'OBG', nama: 'Spesialis Obstetri & Ginekologi (Kandungan)' },
  { kode: 'PAR', nama: 'Spesialis Paru & Pernapasan' },
  { kode: 'THT', nama: 'Spesialis THT-KL' },
  { kode: 'KUL', nama: 'Spesialis Kulit & Kelamin' },
];

export interface PcareVisitItem {
  id: string;
  noKunjungan: string | null;
  noRujukan?: string | null;
  queueId?: string | null;
  noKartu: string;
  nik?: string | null;
  namaPasien: string;
  poliKode: string;
  poliNama: string;
  diagnosaKode: string;
  diagnosaNama: string;
  statusPulang: string;
  namaPpkRujuk?: string | null;
  isBridged: boolean;
  bridgingStatus: string;
  createdAt?: string;
}

interface PcareViewProps {
  onOpenSettings?: () => void;
  onNavigateToOperator?: () => void;
}

export const PcareView: React.FC<PcareViewProps> = ({
  onOpenSettings,
  onNavigateToOperator,
}) => {
  const {
    queues,
    poliList,
    bpjsConfig,
    addQueue,
    finishQueue,
    testBridgingPing,
    switchBpjsEnvironment,
    isSyncingPending,
    pendingSyncSummary,
    syncPendingToBpjs,
  } = useQueue();
  const [isSwitchingEnv, setIsSwitchingEnv] = useState<boolean>(false);

  // Active sub-tab
  const [activeTab, setActiveTab] = useState<'PELAYANAN' | 'PENDAFTARAN' | 'RUJUKAN' | 'RIWAYAT'>('PELAYANAN');

  // Selected queue item for examination
  const activeQueues = queues.filter((q) => q.status === 'DIPANGGIL' || q.status === 'DILAYANI' || q.status === 'MENUNGGU');
  const [selectedQueueId, setSelectedQueueId] = useState<string>('');
  const selectedPatient =
    queues.find((q) => q.id === selectedQueueId && (q.status === 'DIPANGGIL' || q.status === 'DILAYANI' || q.status === 'MENUNGGU')) ||
    activeQueues.find((q) => q.status === 'DILAYANI') ||
    activeQueues.find((q) => q.status === 'DIPANGGIL') ||
    activeQueues[0];

  // Vital Signs State
  const [sistole, setSistole] = useState<string>('120');
  const [diastole, setDiastole] = useState<string>('80');
  const [heartRate, setHeartRate] = useState<string>('78');
  const [respRate, setRespRate] = useState<string>('18');
  const [suhu, setSuhu] = useState<string>('36.5');
  const [beratBadan, setBeratBadan] = useState<string>('60');
  const [tinggiBadan, setTinggiBadan] = useState<string>('165');
  const [kesadaran, setKesadaran] = useState<string>('01'); // 01 = Compos Mentis

  // Diagnosis State
  const [selectedIcd10, setSelectedIcd10] = useState<string>('I10');
  const [customIcd10, setCustomIcd10] = useState<string>('');
  const [anamnesa, setAnamnesa] = useState<string>('');
  const [terapiObat, setTerapiObat] = useState<string>('');
  const [statusPulang, setStatusPulang] = useState<string>('1'); // 1 = Berobat Jalan, 2 = Rujuk Vertikal, 3 = Rujuk Horizontal

  // Referral State (Purely backed by /api/rs-rujukan -> MySQL rs_rujukan)
  const [referralHospitals, setReferralHospitals] = useState<ReferralHospital[]>([]);
  const [hospitalDataSource, setHospitalDataSource] = useState<string>('MYSQL');
  const [targetRs, setTargetRs] = useState<string>('');
  const [targetPoliRs, setTargetPoliRs] = useState<string>('INT');
  const [catatanRujukan, setCatatanRujukan] = useState<string>('');
  const [tglRencanaKunjungan, setTglRencanaKunjungan] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [lastIssuedRujukanNo, setLastIssuedRujukanNo] = useState<string | null>(null);

  // Registration State
  const [regSearchQuery, setRegSearchQuery] = useState<string>('');
  const [isSearchingPeserta, setIsSearchingPeserta] = useState<boolean>(false);
  const [regNikInput, setRegNikInput] = useState<string>('');
  const [regNoBpjsInput, setRegNoBpjsInput] = useState<string>('');
  const [regNamaInput, setRegNamaInput] = useState<string>('');
  const [regPoli, setRegPoli] = useState<string>('UMU');
  const [regKeluhan, setRegKeluhan] = useState<string>('');
  const [regJenisKunjungan, setRegJenisKunjungan] = useState<string>('1'); // 1 = Sakit, 2 = Sehat
  const [searchPesertaResult, setSearchPesertaResult] = useState<any>(null);

  // Submission & Loading
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isSubmittingReg, setIsSubmittingReg] = useState<boolean>(false);
  const [isSubmittingRujukan, setIsSubmittingRujukan] = useState<boolean>(false);
  const [isTestingPing, setIsTestingPing] = useState<boolean>(false);

  // Live PCare visit history strictly loaded from MySQL /api/pcare/visits (no static/local seed data)
  const [pcareVisitLogs, setPcareVisitLogs] = useState<PcareVisitItem[]>([]);
  const [isLoadingVisits, setIsLoadingVisits] = useState<boolean>(false);
  const [visitsLoadError, setVisitsLoadError] = useState<string | null>(null);
  const [visitSearch, setVisitSearch] = useState<string>('');
  const [visitMonth, setVisitMonth] = useState<string>('ALL');
  const [visitYear, setVisitYear] = useState<string>('ALL');

  const visitYearOptions = useMemo(() => {
    const years = new Set<string>([String(new Date().getFullYear())]);
    for (const log of pcareVisitLogs) {
      if (log.createdAt) {
        const d = new Date(log.createdAt);
        if (!Number.isNaN(d.getTime())) years.add(String(d.getFullYear()));
      }
    }
    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [pcareVisitLogs]);

  const filteredVisitLogs = useMemo(() => {
    const q = visitSearch.trim().toLowerCase();
    return pcareVisitLogs.filter((log) => {
      if (visitMonth !== 'ALL' || visitYear !== 'ALL') {
        if (!log.createdAt) return false;
        const d = new Date(log.createdAt);
        if (Number.isNaN(d.getTime())) return false;
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const y = String(d.getFullYear());
        if (visitMonth !== 'ALL' && m !== visitMonth) return false;
        if (visitYear !== 'ALL' && y !== visitYear) return false;
      }
      if (!q) return true;
      const target = [
        log.id,
        log.noKunjungan || '',
        log.noRujukan || '',
        log.noKartu || '',
        log.nik || '',
        log.namaPasien || '',
        log.poliNama || '',
        log.diagnosaKode || '',
        log.diagnosaNama || '',
        log.statusPulang || '',
        log.namaPpkRujuk || '',
      ]
        .join(' ')
        .toLowerCase();
      return target.includes(q);
    });
  }, [pcareVisitLogs, visitSearch, visitMonth, visitYear]);

  const fetchPcareVisits = useCallback(async (showFeedback = false) => {
    setIsLoadingVisits(true);
    setVisitsLoadError(null);
    try {
      const res = await fetch('/api/pcare/visits', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.visits)) {
        setPcareVisitLogs(json.visits);
      } else {
        const msg = json?.message || 'Gagal memuat riwayat kunjungan PCare.';
        setVisitsLoadError(msg);
        if (showFeedback) {
          showSwalError(msg, 'Gagal Memuat');
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Koneksi ke server faskes terputus.';
      setVisitsLoadError(msg);
      if (showFeedback) {
        showSwalError(msg, 'Error Koneksi');
      }
    } finally {
      setIsLoadingVisits(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/rs-rujukan')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.success && Array.isArray(json.hospitals)) {
          setReferralHospitals(json.hospitals);
          setHospitalDataSource(json.source || 'SERVER');
          if (json.hospitals.length > 0) {
            setTargetRs((prev) => prev || json.hospitals[0].kodeFaskes);
          }
        }
      })
      .catch(() => {});

    fetch('/api/pcare/visits', { cache: 'no-store' })
      .then((res) => res.json().catch(() => null).then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        if (ok && json?.success && Array.isArray(json.visits)) {
          setPcareVisitLogs(json.visits);
        } else if (json?.message) {
          setVisitsLoadError(json.message);
        }
      })
      .catch(() => {
        if (active) {
          setVisitsLoadError('Koneksi ke server faskes terputus.');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Calculate IMT (BMI)
  const bbNum = parseFloat(beratBadan) || 0;
  const tbM = (parseFloat(tinggiBadan) || 0) / 100;
  const imt = tbM > 0 ? (bbNum / (tbM * tbM)).toFixed(1) : '-';
  const imtNum = parseFloat(imt) || 0;
  let imtKategori = 'Normal';
  if (imtNum < 18.5) imtKategori = 'Kurang (Underweight)';
  else if (imtNum >= 25 && imtNum < 30) imtKategori = 'Kelebihan (Overweight)';
  else if (imtNum >= 30) imtKategori = 'Obesitas';

  // Handle Search Peserta BPJS (strictly BPJS Bridging API + MySQL patients table, zero mock fallback)
  const handleSearchPeserta = async () => {
    const cleanQuery = regSearchQuery.trim().replace(/\D/g, '');
    if (!cleanQuery) {
      showSwalInfo('Masukkan 16 digit NIK atau 13 digit No. Kartu BPJS', 'Pencarian Peserta');
      return;
    }
    setIsSearchingPeserta(true);
    try {
      const res = await fetch('/api/bpjs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_peserta',
          consId: bpjsConfig.consIdPcare || bpjsConfig.consId,
          secretKey: bpjsConfig.secretKeyPcare || bpjsConfig.secretKey,
          userKey: bpjsConfig.userKey,
          consIdPcare: bpjsConfig.consIdPcare,
          secretKeyPcare: bpjsConfig.secretKeyPcare,
          userKeyPcare: bpjsConfig.userKeyPcare,
          consIdAntrol: bpjsConfig.consIdAntrol,
          secretKeyAntrol: bpjsConfig.secretKeyAntrol,
          userKeyAntrol: bpjsConfig.userKeyAntrol,
          kdFaskes: bpjsConfig.kdFaskes,
          userPcareDev: bpjsConfig.userPcareDev,
          passPcareDev: bpjsConfig.passPcareDev,
          baseUrl: bpjsConfig.baseUrl,
          environment: bpjsConfig.environment,
          isOnline: bpjsConfig.isOnline === true,
          payload: { query: cleanQuery },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.metaData?.code === 200 && data.response?.peserta) {
        const peserta = data.response.peserta;
        setSearchPesertaResult(peserta);
        setRegNikInput(peserta.nik || (cleanQuery.length === 16 ? cleanQuery : ''));
        setRegNoBpjsInput(peserta.noKartu || (cleanQuery.length === 13 ? cleanQuery : ''));
        setRegNamaInput(peserta.nama || '');
      } else {
        setSearchPesertaResult(null);
        if (cleanQuery.length === 16) setRegNikInput(cleanQuery);
        if (cleanQuery.length === 13) setRegNoBpjsInput(cleanQuery);
        showSwalInfo(
          data.metaData?.message || 'Peserta belum ditemukan di data faskes maupun API BPJS. Lengkapi formulir di bawah untuk mendaftarkan pasien baru.',
          'Peserta Belum Terdaftar'
        );
      }
    } catch {
      setSearchPesertaResult(null);
      showSwalError('Gagal memeriksa data peserta ke server faskes / BPJS', 'Pencarian');
    } finally {
      setIsSearchingPeserta(false);
    }
  };

  // Register Patient & Visit to Server + BPJS PCare /pendaftaran
  const handlePendaftaranPcare = async () => {
    const finalNik = (searchPesertaResult?.nik || regNikInput).trim().replace(/\D/g, '');
    const finalNoBpjs = (searchPesertaResult?.noKartu || regNoBpjsInput).trim().replace(/\D/g, '');
    const finalNama = (searchPesertaResult?.nama || regNamaInput).trim();

    if (!finalNik || finalNik.length !== 16) {
      showSwalInfo('NIK 16 digit wajib diisi untuk pendaftaran pasien dan PCare BPJS.', 'Validasi NIK');
      return;
    }
    if (!finalNama) {
      showSwalInfo('Nama lengkap pasien wajib diisi.', 'Validasi Nama');
      return;
    }

    setIsSubmittingReg(true);
    try {
      const createdQueue = await addQueue({
        nik: finalNik,
        noBpjs: finalNoBpjs || undefined,
        namaPasien: finalNama,
        poliKode: regPoli,
        tipePasien: finalNoBpjs ? 'BPJS' : 'UMUM',
        keluhan: regKeluhan.trim() || undefined,
      });

      const regRes = await fetch('/api/bpjs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pcare_pendaftaran',
          consId: bpjsConfig.consIdPcare || bpjsConfig.consId,
          secretKey: bpjsConfig.secretKeyPcare || bpjsConfig.secretKey,
          userKey: bpjsConfig.userKey,
          consIdPcare: bpjsConfig.consIdPcare,
          secretKeyPcare: bpjsConfig.secretKeyPcare,
          userKeyPcare: bpjsConfig.userKeyPcare,
          consIdAntrol: bpjsConfig.consIdAntrol,
          secretKeyAntrol: bpjsConfig.secretKeyAntrol,
          userKeyAntrol: bpjsConfig.userKeyAntrol,
          kdFaskes: bpjsConfig.kdFaskes,
          userPcareDev: bpjsConfig.userPcareDev,
          passPcareDev: bpjsConfig.passPcareDev,
          baseUrl: bpjsConfig.baseUrl,
          environment: bpjsConfig.environment,
          isOnline: bpjsConfig.isOnline === true,
          payload: {
            kdProviderPeserta: bpjsConfig.kdFaskes,
            tglDaftar: new Date().toLocaleDateString('id-ID').replace(/\//g, '-'),
            noKartu: finalNoBpjs || '-',
            kdPoli: regPoli,
            keluhan: regKeluhan.trim() || '-',
            kunjSakit: regJenisKunjungan === '1',
            sistole: 0,
            diastole: 0,
            beratBadan: 0,
            tinggiBadan: 0,
            respRate: 0,
            lingkarPerut: 0,
            heartRate: 0,
            rujukBalik: 0,
            kdTkp: '10',
          },
        }),
      });
      const regJson = await regRes.json().catch(() => ({}));

      setSelectedQueueId(createdQueue.id);
      setRegKeluhan('');
      showSwalSuccess(
        `Antrean & Pendaftaran berhasil disimpan!\nNomor Antrean: ${createdQueue.nomorAntrean}\nPasien: ${createdQueue.namaPasien}\nStatus Bridging: ${regJson?.metaData?.message || 'Tersimpan di Sistem'}`,
        'Pendaftaran PCare Berhasil'
      );
      setActiveTab('PELAYANAN');
    } catch (err: any) {
      showSwalError('Gagal mendaftarkan kunjungan ke sistem / PCare: ' + (err?.message || ''), 'Error Pendaftaran');
    } finally {
      setIsSubmittingReg(false);
    }
  };

  // Submit PCare Examination / Visit (Kunjungan) -> Persists to MySQL pcare_visits + Bridges to BPJS
  const handleSubmitKunjungan = async () => {
    if (!selectedPatient) {
      showSwalInfo('Pilih antrean pasien yang akan diperiksa terlebih dahulu.', 'Pilih Pasien');
      return;
    }

    setIsSubmitting(true);
    try {
      const diagnosaLabel = customIcd10.trim()
        ? customIcd10.trim()
        : POPULAR_ICD10.find((d) => d.code === selectedIcd10)?.name || selectedIcd10;
      const selectedHospital = referralHospitals.find((rs) => rs.kodeFaskes === targetRs);
      const statusPulangText =
        statusPulang === '1'
          ? 'Berobat Jalan'
          : statusPulang === '2'
          ? 'Rujuk Vertikal ke RS'
          : 'Rujuk Horizontal';

      const bpjsRes = await fetch('/api/bpjs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: statusPulang === '2' ? 'pcare_rujukan' : 'pcare_kunjungan',
          consId: bpjsConfig.consIdPcare || bpjsConfig.consId,
          secretKey: bpjsConfig.secretKeyPcare || bpjsConfig.secretKey,
          userKey: bpjsConfig.userKey,
          consIdPcare: bpjsConfig.consIdPcare,
          secretKeyPcare: bpjsConfig.secretKeyPcare,
          userKeyPcare: bpjsConfig.userKeyPcare,
          consIdAntrol: bpjsConfig.consIdAntrol,
          secretKeyAntrol: bpjsConfig.secretKeyAntrol,
          userKeyAntrol: bpjsConfig.userKeyAntrol,
          kdFaskes: bpjsConfig.kdFaskes,
          userPcareDev: bpjsConfig.userPcareDev,
          passPcareDev: bpjsConfig.passPcareDev,
          baseUrl: bpjsConfig.baseUrl,
          environment: bpjsConfig.environment,
          isOnline: bpjsConfig.isOnline === true,
          payload: {
            queueId: selectedPatient.id,
            nik: selectedPatient.nik,
            noKartu: selectedPatient.noBpjs || '-',
            namaPasien: selectedPatient.namaPasien,
            kdPoli: selectedPatient.poliKode,
            poliNama: selectedPatient.poliNama,
            keluhan: anamnesa,
            kdDiag1: selectedIcd10,
            diagnosaNama: diagnosaLabel,
            terapiObat,
            sistole: Number(sistole),
            diastole: Number(diastole),
            heartRate: Number(heartRate),
            respRate: Number(respRate),
            suhu,
            beratBadan: Number(beratBadan) || null,
            tinggiBadan: Number(tinggiBadan) || null,
            kesadaran,
            statusPulang,
            statusPulangLabel: statusPulangText,
            ppkRujuk: statusPulang === '2' ? targetRs : undefined,
            namaPpkRujuk: statusPulang === '2' ? selectedHospital?.nama : undefined,
            poliRujuk: statusPulang === '2' ? targetPoliRs : undefined,
            tglEstRujuk: statusPulang === '2' ? tglRencanaKunjungan : undefined,
            catatan: statusPulang === '2' ? catatanRujukan : undefined,
          },
        }),
      });

      const bpjsJson = await bpjsRes.json().catch(() => ({}));
      if (!bpjsRes.ok || bpjsJson?.metaData?.code >= 400) {
        throw new Error(bpjsJson?.metaData?.message || 'Gagal menyimpan kunjungan PCare.');
      }

      const returnedVisit: PcareVisitItem | undefined = bpjsJson?.response?.visit;
      const officialNoKunjungan = bpjsJson?.response?.noKunjungan || null;
      const officialNoRujukan = bpjsJson?.response?.noRujukan || null;

      if (officialNoRujukan) {
        setLastIssuedRujukanNo(officialNoRujukan);
      }

      await fetchPcareVisits(false);

      // Complete queue in context (Task ID 6 Selesai Pelayanan Poli)
      await finishQueue(selectedPatient.id);

      setAnamnesa('');
      setTerapiObat('');
      setCustomIcd10('');

      const bridgeNote = bpjsJson?.response?.isBridged
        ? `Terkirim ke BPJS Bridging API (${officialNoKunjungan ? `No. Kunjungan: ${officialNoKunjungan}` : '201 Created'}).`
        : bpjsJson?.metaData?.message || 'Tersimpan di sistem faskes (Bridging API BPJS sedang Nonaktif).';

      if (statusPulang === '2') {
        showSwalSuccess(
          `Kunjungan & Rujukan berhasil disimpan!\n\nID Kunjungan: ${returnedVisit?.id || '-'}\n${officialNoKunjungan ? `No. Kunjungan BPJS: ${officialNoKunjungan}\n` : ''}${officialNoRujukan ? `No. Rujukan BPJS: ${officialNoRujukan}\n` : ''}RS Tujuan: ${selectedHospital?.nama || targetRs || '-'}\nDiagnosa: ${diagnosaLabel}\n\n${bridgeNote}`,
          'Kunjungan & Rujukan Tersimpan'
        );
      } else {
        showSwalSuccess(
          `Pelayanan Dokter PCare berhasil disimpan!\n\nID Kunjungan: ${returnedVisit?.id || '-'}\n${officialNoKunjungan ? `No. Kunjungan BPJS: ${officialNoKunjungan}\n` : ''}Pasien: ${selectedPatient.namaPasien}\nDiagnosa: ${diagnosaLabel}\n\n${bridgeNote}`,
          'Kunjungan PCare Tersimpan'
        );
      }
    } catch (err: any) {
      showSwalError('Gagal mengirim/menyimpan data kunjungan PCare: ' + (err?.message || ''), 'Error PCare');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submit Dedicated Referral Tab -> Persists to MySQL pcare_visits + Bridges to BPJS
  const handleSubmitRujukan = async () => {
    const patientNoKartu = selectedPatient?.noBpjs || searchPesertaResult?.noKartu || '';
    const patientNik = selectedPatient?.nik || searchPesertaResult?.nik || '';
    const patientNama = selectedPatient?.namaPasien || searchPesertaResult?.nama || '';

    if (!patientNama) {
      showSwalInfo('Pilih pasien dari Antrean (Tab Pelayanan) atau Cek Peserta BPJS (Tab Pendaftaran) terlebih dahulu sebelum menerbitkan rujukan.', 'Pilih Pasien');
      return;
    }

    if (!targetRs) {
      showSwalInfo('Pilih Rumah Sakit rujukan tujuan terlebih dahulu.', 'Pilih RS Rujukan');
      return;
    }

    setIsSubmittingRujukan(true);
    try {
      const selectedRs = referralHospitals.find((r) => r.kodeFaskes === targetRs);
      const diagnosaLabel = POPULAR_ICD10.find((d) => d.code === selectedIcd10)?.name || selectedIcd10;

      const res = await fetch('/api/bpjs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pcare_rujukan',
          consId: bpjsConfig.consIdPcare || bpjsConfig.consId,
          secretKey: bpjsConfig.secretKeyPcare || bpjsConfig.secretKey,
          userKey: bpjsConfig.userKey,
          consIdPcare: bpjsConfig.consIdPcare,
          secretKeyPcare: bpjsConfig.secretKeyPcare,
          userKeyPcare: bpjsConfig.userKeyPcare,
          consIdAntrol: bpjsConfig.consIdAntrol,
          secretKeyAntrol: bpjsConfig.secretKeyAntrol,
          userKeyAntrol: bpjsConfig.userKeyAntrol,
          kdFaskes: bpjsConfig.kdFaskes,
          userPcareDev: bpjsConfig.userPcareDev,
          passPcareDev: bpjsConfig.passPcareDev,
          baseUrl: bpjsConfig.baseUrl,
          environment: bpjsConfig.environment,
          isOnline: bpjsConfig.isOnline === true,
          payload: {
            queueId: selectedPatient?.id || null,
            nik: patientNik || null,
            noKartu: patientNoKartu || '-',
            namaPasien: patientNama,
            kdPoli: selectedPatient?.poliKode || 'UMU',
            poliNama: selectedPatient?.poliNama || 'Poli Umum',
            ppkRujuk: targetRs,
            namaPpkRujuk: selectedRs?.nama,
            poliRujuk: targetPoliRs,
            tglEstRujuk: tglRencanaKunjungan,
            kdDiag: selectedIcd10,
            kdDiag1: selectedIcd10,
            diagnosaNama: diagnosaLabel,
            catatan: catatanRujukan,
            statusPulang: '2',
            statusPulangLabel: 'Rujuk Vertikal ke RS',
          },
        }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.metaData?.code >= 400) {
        throw new Error(json?.metaData?.message || 'Gagal menerbitkan surat rujukan.');
      }

      const returnedVisit: PcareVisitItem | undefined = json?.response?.visit;
      const officialNoRujukan = json?.response?.noRujukan || null;
      setLastIssuedRujukanNo(officialNoRujukan || returnedVisit?.id || null);

      await fetchPcareVisits(false);

      showSwalSuccess(
        `Rujukan PCare berhasil disimpan!\n\nPasien: ${patientNama}\nID Rujukan: ${returnedVisit?.id || '-'}\n${officialNoRujukan ? `No. Rujukan BPJS: ${officialNoRujukan}\n` : ''}Faskes Tujuan: ${selectedRs?.nama || targetRs} (${selectedRs?.kota || ''}, ${selectedRs?.provinsi || ''})\nStatus: ${json?.metaData?.message || 'Tersimpan'}`,
        'Rujukan PCare Diproses'
      );
    } catch (err: any) {
      showSwalError('Gagal memproses rujukan PCare: ' + (err?.message || ''), 'Error Rujukan');
    } finally {
      setIsSubmittingRujukan(false);
    }
  };

  const handleTestPing = async () => {
    setIsTestingPing(true);
    try {
      const pcareEndpoint =
        bpjsConfig.environment === 'production'
          ? 'https://apijkn.bpjs-kesehatan.go.id/pcare-rest'
          : 'https://apijkn-dev.bpjs-kesehatan.go.id/pcare-rest-dev';
      const res = await testBridgingPing(undefined, { baseUrlOverride: pcareEndpoint });
      if (res && res.success) {
        showSwalSuccess(
          `Koneksi ke Web Service PCare (${bpjsConfig.environment === 'production' ? 'Production' : 'Development'}) terverifikasi aktif. Latensi: ${res.latencyMs} ms.`,
          'PCare Terhubung'
        );
      } else {
        showSwalError(
          res.message || 'Koneksi ke server BPJS belum terhubung. Pastikan firewall dan whitelist IP faskes telah disetujui.',
          'Status Koneksi'
        );
      }
    } catch (e: any) {
      showSwalError('Gagal menguji koneksi: ' + (e?.message || ''), 'Error');
    } finally {
      setIsTestingPing(false);
    }
  };

  const referralPatientName = selectedPatient?.namaPasien || searchPesertaResult?.nama || '';
  const referralPatientCard = selectedPatient?.noBpjs || searchPesertaResult?.noKartu || '';

  return (
    <div className="space-y-6">
      {/* Top Banner: PCare Identity, Status & Quick Action */}
      <div className="bg-gradient-to-r from-emerald-800 via-teal-800 to-slate-900 rounded-3xl p-6 text-white shadow-lg border border-emerald-700/50 relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-8 -translate-y-8 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-200 text-xs font-bold border border-emerald-400/30 flex items-center gap-1.5 shadow-2xs">
                <Stethoscope className="w-3.5 h-3.5 text-emerald-300" />
                <span>MODUL UTAMA BRIDGING 1: PCARE (PRIMARY CARE)</span>
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-slate-200 text-xs font-mono">
                FKTP / Klinik Pratama &amp; TPMD
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold flex items-center gap-1.5 ${
                bpjsConfig.isOnline === true
                  ? 'bg-emerald-400/20 text-emerald-300'
                  : 'bg-amber-400/20 text-amber-200 border border-amber-400/30'
              }`}>
                <span className={`w-2 h-2 rounded-full ${bpjsConfig.isOnline === true ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`} />
                <span>{bpjsConfig.isOnline === true ? 'Bridging Aktif' : 'Belum Terhubung'}</span>
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white flex items-center gap-2">
              <span>Primary Care (PCare) BPJS</span>
            </h1>

            <p className="text-slate-300 text-xs sm:text-sm max-w-2xl leading-relaxed">
              Modul resmi fasilitas kesehatan tingkat pertama yang terhubung langsung ke sistem data faskes
              dan Web Service BPJS Kesehatan untuk pendaftaran peserta, pemeriksaan medis dokter, ICD-10, serta rujukan RS.
            </p>

            {/* Credential Specs Strip */}
            <div className="pt-2 flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
              <div className="flex items-center gap-1.5 bg-black/25 px-2.5 py-1 rounded-lg border border-white/10">
                <span className="text-slate-400">ConsID PCare:</span>
                <span className="font-mono font-bold text-white">{bpjsConfig.consIdPcare || bpjsConfig.consId || '-'}</span>
              </div>
              <div className="flex items-center gap-1.5 bg-black/25 px-2.5 py-1 rounded-lg border border-white/10">
                <span className="text-slate-400">Secret PCare:</span>
                <span className="font-mono font-bold text-teal-300">
                  {bpjsConfig.secretKeyPcareMasked || bpjsConfig.secretKeyMasked || (bpjsConfig.hasSecretKeyPcare ? 'Tersimpan' : '-')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 bg-black/25 px-2.5 py-1 rounded-lg border border-white/10">
                <span className="text-slate-400">User Key PCare:</span>
                <span className="font-mono font-bold text-emerald-300">
                  {bpjsConfig.userKeyPcareMasked || (bpjsConfig.hasUserKeyPcare ? 'Tersimpan' : '-')}
                </span>
              </div>
              <div className="flex items-center gap-1.5 bg-black/25 px-2.5 py-1 rounded-lg border border-white/10">
                <span className="text-slate-400">KD Faskes:</span>
                <span className="font-mono font-bold text-emerald-300">{bpjsConfig.kdFaskes}</span>
              </div>
              <label
                title="Geser untuk memilih koneksi Development (Tester) atau Production (Live)"
                className={`flex items-center gap-2 bg-black/30 px-2.5 py-1 rounded-lg border border-white/15 select-none ${
                  isSwitchingEnv ? 'opacity-60 cursor-wait' : 'cursor-pointer hover:border-emerald-400/50'
                }`}
              >
                <span className="text-slate-400">Mode:</span>
                <span
                  className={`text-[10px] font-extrabold ${
                    bpjsConfig.environment !== 'production' ? 'text-amber-300' : 'text-slate-400'
                  }`}
                >
                  DEV
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Pilih mode koneksi PCare Dev atau Production"
                  checked={bpjsConfig.environment === 'production'}
                  disabled={isSwitchingEnv}
                  onChange={async (e) => {
                    const targetEnv: 'tester' | 'production' = e.target.checked ? 'production' : 'tester';
                    setIsSwitchingEnv(true);
                    try {
                      const res = await switchBpjsEnvironment(targetEnv);
                      const label = targetEnv === 'production' ? 'Production (Live)' : 'Development (Tester)';
                      const uploadedCount = res.syncResult?.uploadedTotal || 0;
                      if (res.success && uploadedCount > 0) {
                        showSwalSuccess(
                          `Koneksi PCare mode ${label} terhubung (${res.latencyMs} ms) & ${uploadedCount} data tertunda berhasil diunggah ke BPJS.`,
                          `Mode ${targetEnv === 'production' ? 'PROD' : 'DEV'} Aktif`
                        );
                      } else if (!res.success && res.message) {
                        showSwalInfo(
                          `Mode dialihkan ke ${label} & tersimpan. Status: ${res.message}`,
                          `Mode ${targetEnv === 'production' ? 'PROD' : 'DEV'} Disimpan`
                        );
                      }
                    } finally {
                      setIsSwitchingEnv(false);
                    }
                  }}
                  className="sr-only peer"
                />
                <span className="relative inline-flex h-4 w-8 shrink-0 items-center rounded-full bg-amber-500 transition-colors peer-checked:bg-emerald-500">
                  <span
                    className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition-transform ${
                      bpjsConfig.environment === 'production' ? 'translate-x-[17px]' : 'translate-x-[3px]'
                    }`}
                  />
                </span>
                <span
                  className={`text-[10px] font-extrabold ${
                    bpjsConfig.environment === 'production' ? 'text-emerald-300' : 'text-slate-400'
                  }`}
                >
                  PROD
                </span>
              </label>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap lg:flex-col gap-2 w-full lg:w-auto shrink-0">
            <button
              onClick={handleTestPing}
              disabled={isTestingPing}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${isTestingPing ? 'animate-spin' : ''}`} />
              <span>{isTestingPing ? 'Menguji Ping...' : 'Uji Koneksi PCare'}</span>
            </button>

            {onOpenSettings && (
              <button
                onClick={onOpenSettings}
                className="px-4 py-2.5 rounded-xl bg-emerald-600/40 hover:bg-emerald-600/60 text-white font-semibold text-xs border border-emerald-400/30 flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-emerald-200" />
                <span>Pengaturan Kredensial</span>
              </button>
            )}

            {onNavigateToOperator && (
              <button
                onClick={onNavigateToOperator}
                className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 font-medium text-xs border border-white/10 flex items-center justify-center gap-1.5 transition-all whitespace-nowrap cursor-pointer"
              >
                <span>Buka Loket Antrean</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sub-Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 border-b border-slate-200">
        <button
          onClick={() => setActiveTab('PELAYANAN')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
            activeTab === 'PELAYANAN'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span>1. Pelayanan &amp; Diagnosa ICD-10 (Dokter)</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${activeTab === 'PELAYANAN' ? 'bg-emerald-900 text-emerald-100' : 'bg-slate-200 text-slate-700'}`}>
            {activeQueues.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('PENDAFTARAN')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
            activeTab === 'PENDAFTARAN'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <UserCheck className="w-4 h-4" />
          <span>2. Pendaftaran PCare &amp; Cek Peserta</span>
        </button>

        <button
          onClick={() => setActiveTab('RUJUKAN')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
            activeTab === 'RUJUKAN'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>3. Rujukan Vertikal (ke RS / FKRTL)</span>
        </button>

        <button
          onClick={() => setActiveTab('RIWAYAT')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
            activeTab === 'RIWAYAT'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          <span>4. Riwayat Kunjungan PCare</span>
          <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${activeTab === 'RIWAYAT' ? 'bg-emerald-900 text-emerald-100' : 'bg-slate-200 text-slate-700'}`}>
            {pcareVisitLogs.length}
          </span>
        </button>
      </div>

      {/* TAB 1: PELAYANAN & PEMERIKSAAN DOKTER */}
      {activeTab === 'PELAYANAN' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Active Patient Queue Selector */}
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-700" />
                  <span>Pasien Antrean Aktif</span>
                </h3>
                <span className="text-[11px] bg-emerald-50 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-200">
                  {activeQueues.length} Aktif
                </span>
              </div>

              {activeQueues.length === 0 ? (
                <div className="p-6 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-xs">
                  <p className="font-medium text-slate-700">Belum ada antrean aktif di poli.</p>
                  <p className="text-[11px] text-slate-400 mt-1">Daftarkan pasien lewat Tab Pendaftaran PCare, Kios, atau Loket terlebih dahulu.</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {activeQueues.map((q) => {
                    const isSelected = selectedPatient?.id === q.id;
                    const isServing = q.status === 'DILAYANI' || q.status === 'DIPANGGIL';

                    return (
                      <button
                        key={q.id}
                        onClick={() => setSelectedQueueId(q.id)}
                        className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-50/90 border-emerald-400 ring-2 ring-emerald-600/20 shadow-xs'
                            : 'bg-white hover:bg-slate-50 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                              isServing ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700'
                            }`}>
                              {q.nomorAntrean}
                            </span>
                            <span className="font-bold text-xs text-slate-900 truncate max-w-[140px]">
                              {q.namaPasien}
                            </span>
                          </div>
                          <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                            q.status === 'DILAYANI'
                              ? 'bg-blue-100 text-blue-800'
                              : q.status === 'DIPANGGIL'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {q.status}
                          </span>
                        </div>

                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                          <span>{q.poliNama}</span>
                          <span className="font-mono text-[10px]">BPJS: {q.noBpjs || '-'}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Quick PCare Endpoint Information Card */}
            <div className="bg-slate-50 rounded-2xl border border-slate-200/80 p-4 text-xs space-y-2">
              <div className="font-bold text-slate-800 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>Spesifikasi Bridging PCare FKTP</span>
              </div>
              <p className="text-slate-600 text-[11px] leading-relaxed">
                Setiap data kunjungan tersimpan langsung di sistem rekam medis faskes dan dikirim ke layanan{' '}
                <code className="text-emerald-800 bg-white px-1 py-0.5 rounded border border-slate-200 font-mono text-[10px]">
                  PCare /kunjungan
                </code>{' '}
                BPJS Trustmark apabila status Bridging BPJS diaktifkan.
              </p>
            </div>
          </div>

          {/* Right Two Columns: Clinical Examination & RME Form */}
          <div className="lg:col-span-2 space-y-5 min-w-0">
            {selectedPatient ? (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-6">
                {/* Active Patient Identity Card */}
                <div className="bg-slate-50/90 rounded-xl p-4 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-black px-2 py-0.5 rounded bg-emerald-700 text-white shrink-0">
                        {selectedPatient.nomorAntrean}
                      </span>
                      <h2 className="text-base font-extrabold text-slate-900 break-words">
                        {selectedPatient.namaPasien}
                      </h2>
                      <span className="text-xs bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full shrink-0">
                        {selectedPatient.tipePasien}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 break-all">
                      NIK: <strong className="font-mono text-slate-800">{selectedPatient.nik || '-'}</strong> · No. Kartu BPJS:{' '}
                      <strong className="font-mono text-slate-800">{selectedPatient.noBpjs || '-'}</strong>
                    </p>
                  </div>

                  <div className="text-left sm:text-right text-xs text-slate-600 shrink-0">
                    <div>Poli: <strong className="text-slate-900">{selectedPatient.poliNama}</strong></div>
                    <div className="text-slate-400 text-[11px]">{selectedPatient.ruangNama}</div>
                  </div>
                </div>

                {/* Section 1: Vital Signs */}
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-3 flex items-center gap-2">
                    <HeartPulse className="w-4 h-4 text-red-500" />
                    <span>1. Tanda-Tanda Vital &amp; Fisik (Wajib PCare)</span>
                  </h4>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Sistole (mmHg)</label>
                      <input
                        type="number"
                        value={sistole}
                        onChange={(e) => setSistole(e.target.value)}
                        className="w-full mt-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-1 focus:ring-emerald-500"
                        placeholder="120"
                      />
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Diastole (mmHg)</label>
                      <input
                        type="number"
                        value={diastole}
                        onChange={(e) => setDiastole(e.target.value)}
                        className="w-full mt-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-1 focus:ring-emerald-500"
                        placeholder="80"
                      />
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Nadi / HR (bpm)</label>
                      <input
                        type="number"
                        value={heartRate}
                        onChange={(e) => setHeartRate(e.target.value)}
                        className="w-full mt-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-1 focus:ring-emerald-500"
                        placeholder="78"
                      />
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Resp. Rate (x/m)</label>
                      <input
                        type="number"
                        value={respRate}
                        onChange={(e) => setRespRate(e.target.value)}
                        className="w-full mt-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-1 focus:ring-emerald-500"
                        placeholder="18"
                      />
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">Suhu (°C)</label>
                      <input
                        type="text"
                        value={suhu}
                        onChange={(e) => setSuhu(e.target.value)}
                        className="w-full mt-1 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:ring-1 focus:ring-emerald-500"
                        placeholder="36.5"
                      />
                    </div>

                    <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">IMT (Otomatis)</label>
                      <div className="mt-1 px-2 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-extrabold text-emerald-800 text-center">
                        {imt}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-600 font-medium mb-1">Berat Badan (kg)</label>
                      <input
                        type="number"
                        value={beratBadan}
                        onChange={(e) => setBeratBadan(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:ring-1 focus:ring-emerald-500"
                        placeholder="60"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 font-medium mb-1">Tinggi Badan (cm)</label>
                      <input
                        type="number"
                        value={tinggiBadan}
                        onChange={(e) => setTinggiBadan(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:ring-1 focus:ring-emerald-500"
                        placeholder="165"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 font-medium mb-1">Kesadaran</label>
                      <select
                        value={kesadaran}
                        onChange={(e) => setKesadaran(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:ring-1 focus:ring-emerald-500"
                      >
                        <option value="01">01 - Compos Mentis</option>
                        <option value="02">02 - Somnolence</option>
                        <option value="03">03 - Sopor</option>
                        <option value="04">04 - Coma</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 font-medium mb-1">Status Gizi (IMT)</label>
                      <div className="px-3 py-1.5 bg-slate-100 rounded-xl text-xs font-semibold text-slate-700 truncate">
                        {imtKategori}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: Anamnesa & Keluhan */}
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2 flex items-center gap-2">
                    <FileText className="w-4 h-4 text-emerald-700" />
                    <span>2. Anamnesa &amp; Keluhan Pasien</span>
                  </h4>
                  <textarea
                    rows={2}
                    value={anamnesa}
                    onChange={(e) => setAnamnesa(e.target.value)}
                    className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    placeholder="Tuliskan keluhan utama, riwayat penyakit sekarang, alergi obat..."
                  />
                </div>

                {/* Section 3: Diagnosa ICD-10 */}
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2 flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 text-emerald-700" />
                    <span>3. Diagnosa ICD-10 (Standar PCare BPJS)</span>
                  </h4>

                  <div className="space-y-2">
                    <label className="block text-[11px] text-slate-600 font-medium">
                      Pilih Diagnosa Primer (Kode ICD-10 FKTP):
                    </label>
                    <select
                      value={selectedIcd10}
                      onChange={(e) => setSelectedIcd10(e.target.value)}
                      className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    >
                      {POPULAR_ICD10.map((d) => (
                        <option key={d.code} value={d.code}>
                          [{d.code}] {d.name}
                        </option>
                      ))}
                    </select>

                    <div className="pt-1">
                      <label className="block text-[11px] text-slate-500 font-medium mb-1">
                        Atau Ketik Kode Diagnosa ICD-10 Lainnya (Bila ada kode khusus):
                      </label>
                      <input
                        type="text"
                        value={customIcd10}
                        onChange={(e) => setCustomIcd10(e.target.value)}
                        placeholder="Contoh: A01.0 - Typhoid fever, atau J45 - Asthma..."
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 4: Terapi & Obat Resep */}
                <div>
                  <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-2 flex items-center gap-2">
                    <Pill className="w-4 h-4 text-emerald-700" />
                    <span>4. Terapi Obat &amp; Resep Farmasi</span>
                  </h4>
                  <input
                    type="text"
                    value={terapiObat}
                    onChange={(e) => setTerapiObat(e.target.value)}
                    className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 focus:ring-1 focus:ring-emerald-500"
                    placeholder="Contoh: Amoxicillin 500mg 3x1, Paracetamol 500mg 3x1 prn..."
                  />
                </div>

                {/* Section 5: Status Pulang */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      5. Status Pulang Pasien
                    </label>
                    <span className="text-[11px] text-slate-500">Hasil Akhir Pelayanan</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setStatusPulang('1')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        statusPulang === '1'
                          ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                          : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="font-bold text-xs">1 - Berobat Jalan</div>
                      <div className={`text-[10px] mt-0.5 ${statusPulang === '1' ? 'text-emerald-100' : 'text-slate-500'}`}>
                        Pasien sembuh / rawat jalan
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStatusPulang('2')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        statusPulang === '2'
                          ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                          : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="font-bold text-xs">2 - Rujuk Vertikal (RS)</div>
                      <div className={`text-[10px] mt-0.5 ${statusPulang === '2' ? 'text-amber-100' : 'text-slate-500'}`}>
                        Rujuk ke FKRTL / Rumah Sakit
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStatusPulang('3')}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        statusPulang === '3'
                          ? 'bg-blue-600 text-white border-blue-700 shadow-xs'
                          : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="font-bold text-xs">3 - Rujuk Horizontal</div>
                      <div className={`text-[10px] mt-0.5 ${statusPulang === '3' ? 'text-blue-100' : 'text-slate-500'}`}>
                        Rujuk ke FKTP lain / Lab
                      </div>
                    </button>
                  </div>

                  {/* If Rujuk Vertikal selected, show hospital selection from MySQL */}
                  {statusPulang === '2' && (
                    <div className="p-3 bg-amber-50/80 rounded-xl border border-amber-200 text-xs space-y-2 animate-in fade-in duration-200">
                      <div className="font-bold text-amber-900 flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-amber-700" />
                        <span>Form Rujukan Vertikal BPJS (FKRTL):</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-amber-800 font-semibold mb-1">
                            Rumah Sakit Tujuan (Seluruh Indonesia · {referralHospitals.length} RS):
                          </label>
                          <SearchableHospitalSelect
                            value={targetRs}
                            onChange={(kode) => setTargetRs(kode)}
                            hospitals={referralHospitals}
                            provinces={INDONESIA_PROVINCES}
                            dataSource={hospitalDataSource}
                            accentColor="amber"
                            onHospitalAdded={(newRs) => {
                              setReferralHospitals((prev) => [newRs, ...prev.filter((r) => r.kodeFaskes !== newRs.kodeFaskes)]);
                              setHospitalDataSource('MYSQL');
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-amber-800 font-semibold mb-1">Poli Spesialis RS:</label>
                          <select
                            value={targetPoliRs}
                            onChange={(e) => setTargetPoliRs(e.target.value)}
                            className="w-full p-2.5 bg-white border border-amber-300 rounded-xl text-xs"
                          >
                            {SPECIALIST_POLIS.map((sp) => (
                              <option key={sp.kode} value={sp.kode}>
                                {sp.nama}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Submit Button */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
                  <div className="text-xs text-slate-500">
                    Data tersimpan otomatis di sistem faskes &amp; dikirim ke PCare Web Service bila Bridging aktif.
                  </div>

                  <button
                    onClick={handleSubmitKunjungan}
                    disabled={isSubmitting}
                    className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                  >
                    <Send className={`w-4 h-4 ${isSubmitting ? 'animate-spin' : ''}`} />
                    <span>{isSubmitting ? 'Menyimpan & Mengirim PCare...' : 'Simpan & Kirim PCare BPJS'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center shadow-xs">
                <Stethoscope className="w-12 h-12 text-slate-300 mx-auto mb-3" />
                <h3 className="text-base font-bold text-slate-800">Pilih Pasien untuk Memulai Pemeriksaan PCare</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                  Pilih salah satu nomor antrean dari daftar pasien di sebelah kiri, atau daftarkan kunjungan baru di tab Pendaftaran PCare.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PENDAFTARAN & CEK KEPESERTAAN BPJS */}
      {activeTab === 'PENDAFTARAN' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs max-w-4xl mx-auto space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-emerald-700 shrink-0" />
              <span>Pendaftaran Kunjungan PCare &amp; Validasi Kepesertaan BPJS</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Cek kepesertaan langsung dari Web Service PCare BPJS (bila Bridging aktif) &amp; data pasien terdaftar faskes.
            </p>
          </div>

          {/* Search Box */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <label className="block text-xs font-bold text-slate-700">
              Cek Kepesertaan (Nomor Kartu BPJS 13 Digit / NIK e-KTP 16 Digit):
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                <input
                  type="text"
                  value={regSearchQuery}
                  onChange={(e) => setRegSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearchPeserta()}
                  placeholder="Masukkan 16 digit NIK atau 13 digit No. Kartu BPJS"
                  className="w-full pl-9 pr-3 py-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono font-medium focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
              <button
                onClick={handleSearchPeserta}
                disabled={isSearchingPeserta}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <Search className={`w-3.5 h-3.5 ${isSearchingPeserta ? 'animate-spin' : ''}`} />
                <span>{isSearchingPeserta ? 'Memeriksa...' : 'Cek Data Peserta'}</span>
              </button>
            </div>
          </div>

          {/* Search Result Card */}
          {searchPesertaResult && (
            <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 text-xs space-y-3 animate-in fade-in duration-200">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-200">
                <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Data Peserta Terverifikasi</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-900 font-bold text-[10px]">
                  {searchPesertaResult.statusPeserta?.keterangan || 'AKTIF'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div>
                  <span className="text-[10px] text-slate-500 block">Nama Peserta:</span>
                  <span className="font-bold text-slate-900">{searchPesertaResult.nama}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">No. Kartu BPJS:</span>
                  <span className="font-mono font-bold text-slate-900">{searchPesertaResult.noKartu || '-'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">NIK:</span>
                  <span className="font-mono font-bold text-slate-900">{searchPesertaResult.nik || '-'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Jenis Kepesertaan:</span>
                  <span className="font-medium text-slate-800">{searchPesertaResult.jenisPeserta || '-'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Hak Kelas Rawat:</span>
                  <span className="font-medium text-slate-800">{searchPesertaResult.kelasRawat || '-'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block">Faskes Tingkat 1 (PPK 1):</span>
                  <span className="font-semibold text-emerald-800">{searchPesertaResult.provUmum?.nmProvider || bpjsConfig.namaFaskes}</span>
                </div>
              </div>
            </div>
          )}

          {/* Registration Form to Send to MySQL + PCare */}
          <div className="space-y-4 pt-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Form Registrasi Kunjungan &amp; PCare
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIK Pasien (16 Digit):</label>
                <input
                  type="text"
                  maxLength={16}
                  value={regNikInput}
                  onChange={(e) => setRegNikInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="16 digit NIK e-KTP"
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No. Kartu BPJS (13 Digit):</label>
                <input
                  type="text"
                  maxLength={13}
                  value={regNoBpjsInput}
                  onChange={(e) => setRegNoBpjsInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="Opsional jika pasien umum"
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap Pasien:</label>
                <input
                  type="text"
                  value={regNamaInput}
                  onChange={(e) => setRegNamaInput(e.target.value)}
                  placeholder="Nama lengkap sesuai KTP/BPJS"
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Poli Tujuan Faskes:</label>
                <select
                  value={regPoli}
                  onChange={(e) => setRegPoli(e.target.value)}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                >
                  {poliList.length > 0 ? (
                    poliList
                      .filter((p) => p.kode !== 'FAR')
                      .map((p) => (
                        <option key={p.kode} value={p.kode}>
                          {p.nama} {p.dokter ? `(${p.dokter})` : ''}
                        </option>
                      ))
                  ) : (
                    <option value="">Data poliklinik belum tersedia</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Kunjungan:</label>
                <select
                  value={regJenisKunjungan}
                  onChange={(e) => setRegJenisKunjungan(e.target.value)}
                  className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-semibold"
                >
                  <option value="1">1 - Kunjungan Sakit (Kuratif)</option>
                  <option value="2">2 - Kunjungan Sehat (Promotif / Preventif)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Keluhan Pasien:</label>
              <input
                type="text"
                value={regKeluhan}
                onChange={(e) => setRegKeluhan(e.target.value)}
                placeholder="Tuliskan keluhan pasien..."
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs"
              />
            </div>

            <div className="pt-3">
              <button
                onClick={handlePendaftaranPcare}
                disabled={isSubmittingReg}
                className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
              >
                <PlusCircle className={`w-4 h-4 ${isSubmittingReg ? 'animate-spin' : ''}`} />
                <span>{isSubmittingReg ? 'Mendaftarkan Antrean & PCare...' : 'Simpan Antrean & Kirim Pendaftaran PCare'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RUJUKAN VERTIKAL (KE RS / FKRTL) */}
      {activeTab === 'RUJUKAN' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-6 shadow-xs max-w-4xl mx-auto space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-amber-600 shrink-0" />
                <span>Penerbitan Surat Rujukan Vertikal BPJS (FKTP ke RS / FKRTL)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Rujukan berjenjang online berbasis kompetensi rumah sakit dan Bridging PCare BPJS.
              </p>
            </div>
            <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 font-bold text-xs border border-amber-200 shrink-0 max-w-full truncate">
              {referralPatientName ? `Pasien: ${referralPatientName}` : 'Belum ada pasien terpilih'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Rumah Sakit Rujukan Tujuan (Seluruh Indonesia · {referralHospitals.length} RS):
              </label>
              <SearchableHospitalSelect
                value={targetRs}
                onChange={(kode) => setTargetRs(kode)}
                hospitals={referralHospitals}
                provinces={INDONESIA_PROVINCES}
                dataSource={hospitalDataSource}
                onHospitalAdded={(newRs) => {
                  setReferralHospitals((prev) => [newRs, ...prev.filter((r) => r.kodeFaskes !== newRs.kodeFaskes)]);
                  setHospitalDataSource('MYSQL');
                }}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Poliklinik Spesialis:</label>
              <select
                value={targetPoliRs}
                onChange={(e) => setTargetPoliRs(e.target.value)}
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium"
              >
                {SPECIALIST_POLIS.map((sp) => (
                  <option key={sp.kode} value={sp.kode}>
                    {sp.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Rencana Tanggal Kunjungan RS:</label>
              <input
                type="date"
                value={tglRencanaKunjungan}
                onChange={(e) => setTglRencanaKunjungan(e.target.value)}
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Diagnosa Rujukan (ICD-10):</label>
              <select
                value={selectedIcd10}
                onChange={(e) => setSelectedIcd10(e.target.value)}
                className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium"
              >
                {POPULAR_ICD10.map((d) => (
                  <option key={d.code} value={d.code}>
                    [{d.code}] {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Medis &amp; Alasan Rujukan:</label>
            <textarea
              rows={3}
              value={catatanRujukan}
              onChange={(e) => setCatatanRujukan(e.target.value)}
              className="w-full p-3 bg-white border border-slate-300 rounded-xl text-xs text-slate-900"
              placeholder="Jelaskan alasan rujukan, riwayat terapi faskes sebelumnya, indikasi medis..."
            />
          </div>

          {/* Preview Surat Rujukan */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-800 pb-1 border-b border-slate-200">
              <span>Ringkasan Surat Rujukan PCare</span>
              <span className="font-mono text-emerald-700">
                {lastIssuedRujukanNo ? `No. ${lastIssuedRujukanNo}` : 'Menunggu penerbitan nomor rujukan'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px] text-slate-600">
              <div>
                Pasien: <strong className="text-slate-900">{referralPatientName || '-'}</strong>
                {referralPatientCard && <span className="block font-mono text-[10px]">{referralPatientCard}</span>}
              </div>
              <div>
                Faskes Asal: <strong className="text-slate-900">{bpjsConfig.namaFaskes}</strong>
              </div>
              <div>
                Faskes Rujukan:{' '}
                <strong className="text-slate-900">
                  {referralHospitals.find((r) => r.kodeFaskes === targetRs)?.nama || targetRs || '-'}
                </strong>
              </div>
              <div>Poli Tujuan: <strong className="text-slate-900">{SPECIALIST_POLIS.find((s) => s.kode === targetPoliRs)?.nama}</strong></div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
            <button
              onClick={() => window.print()}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-2 border border-slate-200 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak Rujukan</span>
            </button>

            <button
              onClick={handleSubmitRujukan}
              disabled={isSubmittingRujukan}
              className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md cursor-pointer"
            >
              <Send className={`w-3.5 h-3.5 ${isSubmittingRujukan ? 'animate-spin' : ''}`} />
              <span>{isSubmittingRujukan ? 'Menyimpan Rujukan...' : 'Simpan & Terbitkan Rujukan BPJS'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: RIWAYAT KUNJUNGAN PCARE */}
      {activeTab === 'RIWAYAT' && (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-emerald-700" />
                <span>Riwayat Kunjungan &amp; Transmisi PCare</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-600" />
                <span>Data diambil langsung dari arsip kunjungan terintegrasi &amp; log BPJS Bridging API.</span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(pcareVisitLogs.some((v) => !v.isBridged) || pendingSyncSummary.pendingVisitsCount > 0) && (
                <button
                  onClick={async () => {
                    const res = await syncPendingToBpjs(undefined, { silent: false });
                    await fetchPcareVisits(true);
                    if (res.uploadedTotal > 0) {
                      showSwalSuccess(res.message, 'Upload BPJS Berhasil');
                    } else if (!res.dbConnected) {
                      showSwalError('Penyimpanan server belum aktif di pratinjau cloud ini.', 'Penyimpanan Belum Siap');
                    } else {
                      showSwalInfo(res.message || 'Belum dapat terhubung ke server BPJS.', 'Status Sinkronisasi');
                    }
                  }}
                  disabled={isSyncingPending}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className={`w-3.5 h-3.5 ${isSyncingPending ? 'animate-bounce' : ''}`} />
                  <span>
                    {isSyncingPending
                      ? 'Mengunggah ke BPJS...'
                      : `Upload Tertunda ke BPJS (${Math.max(
                          pcareVisitLogs.filter((v) => !v.isBridged).length,
                          pendingSyncSummary.pendingVisitsCount
                        )})`}
                  </span>
                </button>
              )}
              <button
                onClick={() => fetchPcareVisits(true)}
                disabled={isLoadingVisits}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingVisits ? 'animate-spin' : ''}`} />
                <span>{isLoadingVisits ? 'Memuat...' : 'Muat Ulang'}</span>
              </button>
            </div>
          </div>

          {/* Filter Per Bulan, Tahun & Pencarian Data */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={visitSearch}
                onChange={(e) => setVisitSearch(e.target.value)}
                placeholder="Cari pasien, No. BPJS, diagnosa, RS..."
                className="w-full h-9 pl-9 pr-8 text-xs rounded-xl border border-slate-300 bg-white focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/15 focus:outline-none font-medium"
              />
              {visitSearch && (
                <button
                  type="button"
                  onClick={() => setVisitSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Hapus pencarian"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filter Bulan Kunjungan"
              value={visitMonth}
              onChange={(e) => setVisitMonth(e.target.value)}
              className="h-9 px-3 text-xs font-semibold rounded-xl border border-slate-300 bg-white text-slate-800 focus:border-emerald-600 focus:outline-none cursor-pointer flex-1 sm:flex-none"
            >
              <option value="ALL">Semua Bulan</option>
              <option value="01">Januari</option>
              <option value="02">Februari</option>
              <option value="03">Maret</option>
              <option value="04">April</option>
              <option value="05">Mei</option>
              <option value="06">Juni</option>
              <option value="07">Juli</option>
              <option value="08">Agustus</option>
              <option value="09">September</option>
              <option value="10">Oktober</option>
              <option value="11">November</option>
              <option value="12">Desember</option>
            </select>

            <select
              aria-label="Filter Tahun Kunjungan"
              value={visitYear}
              onChange={(e) => setVisitYear(e.target.value)}
              className="h-9 px-3 text-xs font-semibold rounded-xl border border-slate-300 bg-white text-slate-800 focus:border-emerald-600 focus:outline-none cursor-pointer flex-1 sm:flex-none"
            >
              <option value="ALL">Semua Tahun</option>
              {visitYearOptions.map((y) => (
                <option key={y} value={y}>
                  Tahun {y}
                </option>
              ))}
            </select>

            {(visitSearch.trim() !== '' || visitMonth !== 'ALL' || visitYear !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setVisitSearch('');
                  setVisitMonth('ALL');
                  setVisitYear('ALL');
                }}
                className="h-9 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-600 flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}

            <span className="text-[11px] font-mono text-slate-500 sm:ml-auto">
              {filteredVisitLogs.length} / {pcareVisitLogs.length} kunjungan
            </span>
          </div>

          {visitsLoadError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{visitsLoadError}</span>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3">No. Kunjungan / ID</th>
                  <th className="p-3">No. Kartu BPJS</th>
                  <th className="p-3">Nama Pasien</th>
                  <th className="p-3">Poli Faskes</th>
                  <th className="p-3">Diagnosa ICD-10</th>
                  <th className="p-3">Status Pulang</th>
                  <th className="p-3">Waktu</th>
                  <th className="p-3 text-center">Status Bridging</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVisitLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-10 text-center text-slate-500">
                      <div className="flex flex-col items-center gap-1.5">
                        <Database className="w-8 h-8 text-slate-300" />
                        <p className="font-semibold text-slate-700">
                          {isLoadingVisits
                            ? 'Memuat data kunjungan...'
                            : pcareVisitLogs.length > 0
                            ? 'Tidak ada kunjungan yang sesuai filter bulan, tahun, atau pencarian.'
                            : 'Belum ada riwayat kunjungan PCare.'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          Lakukan pemeriksaan pasien pada tab Pelayanan &amp; Diagnosa atau terbitkan rujukan untuk mencatat data kunjungan.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredVisitLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="p-3 font-mono font-bold text-emerald-800">
                        {log.noKunjungan ? (
                          <span>{log.noKunjungan}</span>
                        ) : (
                          <span className="text-slate-600 text-[11px]" title="ID Kunjungan Faskes (Belum terbit No. Kunjungan BPJS)">
                            {log.id}
                          </span>
                        )}
                      </td>
                      <td className="p-3 font-mono text-slate-600">
                        {log.noKartu || '-'}
                      </td>
                      <td className="p-3 font-bold text-slate-900">
                        {log.namaPasien}
                      </td>
                      <td className="p-3 text-slate-600">
                        {log.poliNama}
                      </td>
                      <td className="p-3 text-slate-800 font-medium max-w-[220px] truncate" title={`[${log.diagnosaKode}] ${log.diagnosaNama}`}>
                        [{log.diagnosaKode}] {log.diagnosaNama}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          log.statusPulang.includes('Rujuk')
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {log.statusPulang}
                        </span>
                        {log.noRujukan && (
                          <div className="text-[10px] font-mono text-amber-800 mt-0.5">
                            Rujuk: {log.noRujukan}
                          </div>
                        )}
                        {!log.noRujukan && log.namaPpkRujuk && (
                          <div className="text-[10px] text-slate-500 mt-0.5 truncate max-w-[160px]" title={log.namaPpkRujuk}>
                            RS: {log.namaPpkRujuk}
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-slate-500 whitespace-nowrap">
                        {log.createdAt
                          ? new Date(log.createdAt).toLocaleString('id-ID', {
                              dateStyle: 'short',
                              timeStyle: 'short',
                            })
                          : '-'}
                      </td>
                      <td className="p-3 text-center">
                        {log.isBridged ? (
                          <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full border border-emerald-200 font-bold">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Terkirim ke BPJS (OK)</span>
                          </span>
                        ) : log.bridgingStatus === 'BPJS_UNREACHABLE_SAVED_MYSQL' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] bg-amber-50 text-amber-800 px-2 py-0.5 rounded-full border border-amber-200 font-bold">
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            <span>Tersimpan Sistem (API BPJS Timeout)</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full border border-slate-200 font-bold">
                            <Database className="w-3 h-3 text-slate-500" />
                            <span>Tersimpan Sistem (Bridging Off)</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

