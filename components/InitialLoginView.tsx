'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { useAuth } from '@/lib/auth-context';
import { useQueue } from '@/lib/queue-context';
import { showSwalSuccess, showSwalError } from '@/lib/swal';
import { exportOperatingManualPdf } from '@/lib/client-pdf-manual';
import {
  Lock,
  User,
  Key,
  Eye,
  EyeOff,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  LogIn,
  Users,
  Building2,
  Check,
  FileText,
} from 'lucide-react';

interface InitialLoginViewProps {
  onBypassToKiosk?: () => void;
}

export const InitialLoginView: React.FC<InitialLoginViewProps> = ({ onBypassToKiosk }) => {
  const { login, isLoading } = useAuth();
  const { bpjsConfig } = useQueue();

  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!username.trim() || !password.trim()) {
      setErrorMessage('Harap masukkan username dan password');
      showSwalError('Harap masukkan username dan password', 'Form Belum Lengkap');
      return;
    }

    const result = await login(username.trim(), password.trim());
    if (result.success) {
      setSuccessMessage(result.message);
      showSwalSuccess(result.message, 'Login Berhasil');
    } else {
      setErrorMessage(result.message);
      showSwalError(result.message, 'Gagal Masuk');
    }
  };

  return (
    <div className="relative h-dvh w-full bg-gradient-to-b from-slate-50 via-white to-slate-100 text-slate-800 flex flex-col justify-between px-4 sm:px-6 lg:px-8 py-2 font-sans overflow-hidden">
      {/* Large Transparent Background Watermark Logo */}
      <div className="fixed inset-0 flex items-center justify-center pointer-events-none overflow-hidden select-none z-0">
        <div className="relative w-[500px] h-[500px] sm:w-[680px] sm:h-[680px] lg:w-[860px] lg:h-[860px] opacity-[0.045] grayscale transform -rotate-12">
          <Image
            src="/assets/images/Logo-01.jpg_cdb7cbc6.jpeg"
            alt="Watermark Logo Somban Medika"
            fill
            className="object-contain"
            referrerPolicy="no-referrer"
            priority
          />
        </div>
      </div>

      {/* Top-Left Corner Brand Lockup */}
      <div className="relative z-10 w-full shrink-0 flex items-center justify-start">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-lg overflow-hidden bg-white shadow-xs border border-slate-200 flex items-center justify-center shrink-0">
            <Image
              src="/assets/images/Logo-01.jpg_cdb7cbc6.jpeg"
              alt="Logo Klinik Somban Medika"
              width={36}
              height={36}
              className="w-full h-full object-contain p-0.5"
              referrerPolicy="no-referrer"
              priority
            />
          </div>
          <span className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 truncate">
            {bpjsConfig.namaFaskes || 'KLINIK SOMBAN MEDIKA'}
          </span>
        </div>
      </div>

      {/* Main Container */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl mx-auto w-full flex items-center py-1 overflow-y-auto">
        <div className="w-full grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 items-center my-auto">
          {/* Left Column: Information & Public Security Standards */}
          <div className="hidden md:block md:col-span-6 space-y-4 text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Portal Otentikasi Petugas Faskes Terdaftar</span>
            </div>

            <div className="space-y-2">
              <h2 className="text-xl lg:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
                Akses Sistem Pelayanan Antrean &amp; Rekam Medis
              </h2>
              <p className="text-xs lg:text-sm text-slate-600 leading-relaxed">
                Portal ini ditujukan untuk petugas dan tenaga medis berwenang pada faskes {bpjsConfig.namaFaskes}. Seluruh sesi terenkripsi sesuai regulasi UU PDP No. 27/2022.
              </p>
            </div>

            {/* Clinical Features Info */}
            <div className="bg-white/90 backdrop-blur-xs rounded-2xl p-4 border border-slate-200 shadow-xs space-y-2.5">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                Modul Pelayanan Faskes
              </h4>
              <div className="grid grid-cols-2 gap-2.5 text-xs lg:text-sm text-slate-600">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Poli Umum &amp; Poli Gigi</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Apotek &amp; Farmasi (Task 7)</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Loket Admisi &amp; TV Display</span>
                </div>
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Rekam Medis &amp; Keamanan</span>
                </div>
              </div>
            </div>

            {/* Bridging Status Note */}
            <div className="flex items-center gap-3 p-3.5 bg-slate-50/90 rounded-2xl border border-slate-200 text-xs text-slate-600">
              <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center shrink-0">
                <Building2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-slate-800 text-xs lg:text-sm">Antrean Online &amp; PCare Connected</p>
                <p className="text-xs text-slate-500">
                  Pembaruan Task ID 1 s/d 7 disinkronkan langsung ke server BPJS Kesehatan.
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Public Login Form Card */}
          <div className="md:col-span-6">
            <div className="bg-gradient-to-br from-emerald-950 via-teal-900 to-slate-900 rounded-2xl p-3.5 sm:p-4 shadow-xl shadow-emerald-950/25 border border-emerald-700/50 text-white relative overflow-hidden">
              {/* Ambient Gradient Glow Accents */}
              <div
                className="absolute -top-16 -left-16 w-40 h-40 rounded-full bg-emerald-400/15 blur-2xl pointer-events-none"
                aria-hidden="true"
              />
              <div
                className="absolute -bottom-16 -right-12 w-44 h-44 rounded-full bg-teal-300/15 blur-2xl pointer-events-none"
                aria-hidden="true"
              />

              {/* Background Large Transparent Watermark Icon */}
              <div
                className="absolute -right-6 -bottom-8 pointer-events-none select-none text-white/[0.06] z-0"
                aria-hidden="true"
              >
                <ShieldCheck className="w-44 h-44 sm:w-52 sm:h-52 transform -rotate-12" strokeWidth={1.2} />
              </div>

              <div className="flex items-center justify-between gap-2.5 pb-2 border-b border-white/15 mb-2.5 relative z-10">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-extrabold text-white tracking-tight">Formulir Login Petugas</h3>
                  <p className="text-[10px] sm:text-[11px] text-emerald-100/80">Masukkan identitas akun petugas faskes terdaftar</p>
                </div>
                <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-500/20 text-emerald-200 flex items-center justify-center border border-emerald-400/30 shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                </div>
              </div>

              {/* Error Message */}
              {errorMessage && (
                <div className="mb-2 p-2 bg-red-950/80 border border-red-400/40 rounded-lg flex items-start gap-1.5 text-[11px] text-red-100 animate-in fade-in relative z-10">
                  <AlertCircle className="w-3.5 h-3.5 text-red-300 shrink-0 mt-0.5" />
                  <div className="leading-snug">
                    <strong className="font-bold">Otentikasi Gagal: </strong>
                    {errorMessage}
                  </div>
                </div>
              )}

              {/* Success Message */}
              {successMessage && (
                <div className="mb-2 p-2 bg-emerald-900/80 border border-emerald-400/40 rounded-lg flex items-start gap-1.5 text-[11px] text-emerald-100 animate-in fade-in relative z-10">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                  <div className="leading-snug">
                    <strong className="font-bold">Berhasil: </strong>
                    {successMessage}
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-2 relative z-10">
                {/* Username Input */}
                <div>
                  <label className="block text-[10px] font-bold text-emerald-100 uppercase tracking-wider mb-0.5">
                    Username Petugas / ID
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                      <User className="w-3.5 h-3.5" />
                    </div>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      required
                      placeholder="Masukkan username petugas..."
                      className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-white/25 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-emerald-400 text-xs sm:text-[13px] font-medium text-slate-900 placeholder:text-slate-400 bg-white/95 shadow-sm"
                    />
                  </div>
                </div>

                {/* Password Input */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-0.5">
                    <label className="block text-[10px] font-bold text-emerald-100 uppercase tracking-wider">
                      Password Akun
                    </label>
                    <span className="text-[10px] text-emerald-300 font-mono font-semibold">Password Awal: 000000</span>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                      <Key className="w-3.5 h-3.5" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="Masukkan password akun (awal: 000000)..."
                      className="w-full pl-9 pr-9 py-1.5 rounded-lg border border-white/25 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-emerald-400 text-xs sm:text-[13px] font-mono text-slate-900 placeholder:text-slate-400 bg-white/95 shadow-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] text-emerald-100/80 leading-tight">
                    Password awal: <code className="bg-white/15 text-emerald-200 font-bold px-1 py-0.2 rounded font-mono border border-white/15">000000</code> · Otomatis ubah password saat login awal.
                  </p>
                </div>

                {/* Submit Button */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-1.5 sm:py-2 px-3 rounded-lg bg-gradient-to-r from-emerald-400 to-teal-300 hover:from-emerald-300 hover:to-teal-200 text-slate-950 font-extrabold text-xs sm:text-[13px] shadow-md shadow-emerald-950/30 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isLoading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-slate-900/30 border-t-slate-900 rounded-full animate-spin" />
                      <span>Memverifikasi akun...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-3.5 h-3.5" />
                      <span>Masuk ke Sistem Faskes</span>
                    </>
                  )}
                </button>
              </form>

              {/* Divider */}
              <div className="relative my-2 z-10 flex items-center gap-2.5">
                <div className="flex-1 border-t border-white/15" />
                <span className="text-emerald-200/75 font-semibold uppercase tracking-wider text-[9px] shrink-0">
                  Atau Akses Pasien
                </span>
                <div className="flex-1 border-t border-white/15" />
              </div>

              {/* Direct Patient Kiosk Bypass */}
              <div className="space-y-1.5 relative z-10">
                {onBypassToKiosk && (
                  <button
                    type="button"
                    onClick={onBypassToKiosk}
                    className="w-full py-1.5 px-3 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Buka Kios Mandiri Antrean (Mode Layanan Pasien)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const ok = exportOperatingManualPdf({
                      namaFaskes: bpjsConfig.namaFaskes,
                      kdFaskes: bpjsConfig.kdFaskes,
                      environment: bpjsConfig.environment,
                    });
                    if (ok) {
                      showSwalSuccess('Buku Panduan Pengoperasian (PDF) berhasil diunduh.', 'Unduh Berhasil');
                    }
                  }}
                  className="w-full py-1.5 px-3 rounded-lg border border-emerald-400/30 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Unduh Buku Panduan Pengoperasian (PDF)</span>
                </button>
              </div>

              {/* Faskes System Footnote */}
              <div className="mt-2 pt-1.5 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-[10px] text-emerald-100/75 font-medium relative z-10">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" />
                  <span>Terverifikasi Antrean Online &amp; PCare BPJS</span>
                </span>
                <span className="font-mono text-emerald-300 font-semibold">KD: {bpjsConfig.kdFaskes}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Hospital Footer - Running Text */}
      <div className="relative z-10 max-w-6xl mx-auto w-full shrink-0 py-1 text-[11px] text-slate-600 border-t border-slate-200/80 overflow-hidden bg-slate-100/60">
        <div className="w-full overflow-hidden whitespace-nowrap">
          <p className="animate-footer-marquee font-medium" suppressHydrationWarning>
            © {new Date().getFullYear()} {bpjsConfig.namaFaskes} (Kode: {bpjsConfig.kdFaskes}) · Sistem Antrean Online Terintegrasi BPJS Kesehatan (Mobile JKN &amp; PCare)
          </p>
        </div>
      </div>
    </div>
  );
};
