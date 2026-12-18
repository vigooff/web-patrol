'use client';

import { useEffect, useRef, useState } from 'react';
import { ScanLine, X } from 'lucide-react';
import type { Html5Qrcode } from 'html5-qrcode';
import { scanQrNative } from '@/lib/native/barcode';
import { isNativePlatform } from '@/lib/utils/platform';

/**
 * Pemindai QR 3 lapis dengan transisi otomatis:
 *
 *  Lapis 1  ML Kit native (Google Code Scanner)      -> scanQrNative()
 *  Lapis 2  html5-qrcode di dalam WebView             -> WebQrOverlay (di bawah)
 *  Lapis 3  input manual                              -> milik halaman; komponen ini
 *                                                        hanya memberi sinyal onNoCamera
 *
 * Aturan transisi:
 *  - Lapis 1 terbaca            -> onDetected
 *  - Lapis 1 ditutup pegawai    -> berhenti (bukan kegagalan, tidak pindah lapis)
 *  - Lapis 1 tidak tersedia/gagal -> otomatis buka lapis 2
 *  - Lapis 2 terbaca            -> onDetected
 *  - Lapis 2 gagal (izin ditolak, kamera tidak ada, tidak merespons) -> onNoCamera
 *  - Pegawai menutup lapis 2    -> berhenti
 */

const READER_ID = 'qr-web-reader';
const START_TIMEOUT_MS = 10_000;

type Phase = 'idle' | 'native' | 'web';

export interface QrScanButtonProps {
  /** Dipanggil sekali begitu kode QR terbaca (dari lapis 1 atau 2). */
  onDetected: (code: string) => void;
  /** Dipanggil bila semua lapis kamera gagal; halaman menampilkan input manual (lapis 3). */
  onNoCamera: (reason: string) => void;
  /** Isi true saat permintaan scan sedang berjalan, supaya tidak ada scan ganda. */
  disabled?: boolean;
}

// ─────────────────────────────────────────
// Helper
// ─────────────────────────────────────────

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Di aplikasi native, minta izin kamera Android lebih dulu supaya getUserMedia di WebView tidak macet. */
async function ensureCameraPermission(): Promise<void> {
  if (!isNativePlatform()) return; // browser meminta izin sendiri lewat getUserMedia

  const { Camera } = await import('@capacitor/camera');
  const current = await Camera.checkPermissions();
  if (current.camera === 'granted') return;

  const requested = await Camera.requestPermissions({ permissions: ['camera'] });
  if (requested.camera !== 'granted') {
    throw new Error(
      'Izin kamera ditolak. Aktifkan di Pengaturan > Aplikasi > Field ERP > Izin, atau ketik kode secara manual.',
    );
  }
}

function cameraErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('izin kamera')) return raw;
  if (lower.includes('notallowed') || lower.includes('permission')) {
    return 'Izin kamera ditolak. Aktifkan di Pengaturan > Aplikasi > Field ERP > Izin, atau ketik kode secara manual.';
  }
  if (lower.includes('notfound') || lower.includes('no camera')) {
    return 'Kamera tidak ditemukan di perangkat ini. Ketik kode secara manual.';
  }
  return raw || 'Kamera tidak dapat dibuka. Ketik kode secara manual.';
}

// ─────────────────────────────────────────
// Lapis 2: html5-qrcode di dalam WebView
// ─────────────────────────────────────────

interface WebQrOverlayProps {
  onDetected: (code: string) => void;
  onFailed: (reason: string) => void;
  onClose: () => void;
}

function WebQrOverlay({ onDetected, onFailed, onClose }: WebQrOverlayProps) {
  // Callback disimpan di ref supaya kamera tidak restart tiap halaman render ulang.
  const onDetectedRef = useRef(onDetected);
  const onFailedRef = useRef(onFailed);
  useEffect(() => {
    onDetectedRef.current = onDetected;
    onFailedRef.current = onFailed;
  }, [onDetected, onFailed]);

  useEffect(() => {
    let cancelled = false; // true begitu komponen dilepas (termasuk remount StrictMode)
    let started = false;
    let scanner: Html5Qrcode | null = null;

    async function stopScanner(): Promise<void> {
      const current = scanner;
      if (!current || !started) return;
      started = false;
      try {
        await current.stop();
        current.clear();
      } catch {
        /* sudah berhenti */
      }
    }

    async function run(): Promise<void> {
      try {
        await ensureCameraPermission();
        if (cancelled) return;

        const { Html5Qrcode: Html5QrcodeClass, Html5QrcodeSupportedFormats } = await import(
          'html5-qrcode'
        );
        if (cancelled) return;

        const instance = new Html5QrcodeClass(READER_ID, {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        scanner = instance;

        let handled = false;

        const startPromise = instance
          .start(
            { facingMode: 'environment' },
            {
              fps: 10,
              qrbox: (width, height) => {
                const size = Math.floor(Math.min(width, height) * 0.7);
                return { width: size, height: size };
              },
            },
            (decodedText) => {
              // Callback ini bisa terpanggil berkali-kali untuk QR yang sama.
              if (handled || cancelled) return;
              handled = true;
              onDetectedRef.current(decodedText.trim());
            },
            undefined,
          )
          .then(() => {
            started = true;
            // Dilepas saat start masih berjalan: matikan kamera sekarang.
            if (cancelled) void stopScanner();
          });

        await withTimeout(
          startPromise,
          START_TIMEOUT_MS,
          'Kamera tidak merespons. Coba lagi atau ketik kode secara manual.',
        );
      } catch (err) {
        if (!cancelled) onFailedRef.current(cameraErrorMessage(err));
      }
    }

    void run();

    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[100] flex flex-col" style={{ background: '#000' }}>
      <div className="flex items-center justify-between px-5 pt-8 pb-3">
        <p className="text-sm font-bold text-white">Arahkan kamera ke QR checkpoint</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup pemindai"
          className="w-10 h-10 rounded-full flex items-center justify-center"
          style={{ background: 'rgba(255,255,255,0.15)' }}
        >
          <X size={20} color="#fff" />
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center px-4">
        <div id={READER_ID} className="w-full max-w-md" />
      </div>

      <p className="text-xs text-center pb-10 px-6" style={{ color: 'rgba(255,255,255,0.7)' }}>
        Tidak terbaca? Tutup lalu ketik kode secara manual.
      </p>
    </div>
  );
}

// ─────────────────────────────────────────
// Tombol + orkestrasi lapis
// ─────────────────────────────────────────

export default function QrScanButton({ onDetected, onNoCamera, disabled }: QrScanButtonProps) {
  const [phase, setPhase] = useState<Phase>('idle');

  async function handleStart() {
    if (disabled || phase !== 'idle') return;

    setPhase('native');
    const result = await scanQrNative(); // Lapis 1

    if (result.status === 'ok') {
      setPhase('idle');
      onDetected(result.value);
      return;
    }
    if (result.status === 'cancelled') {
      setPhase('idle'); // pegawai menutup sendiri: tidak pindah lapis
      return;
    }

    console.warn('[qr] lapis 1 tidak tersedia, pindah ke lapis 2:', result.reason);
    setPhase('web'); // Lapis 2 otomatis
  }

  const isDev = process.env.NODE_ENV === 'development';

  return (
    <>
      <button
        type="button"
        onClick={handleStart}
        disabled={disabled || phase !== 'idle'}
        className="w-full py-3.5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-40"
        style={{ background: 'var(--text-primary)', color: '#fff' }}
      >
        <ScanLine size={18} />
        {phase === 'native' ? 'Membuka kamera...' : 'Scan dengan Kamera'}
      </button>

      {/* Hanya tampil di mode dev: memaksa lapis 2 untuk pengujian. Hilang di build produksi. */}
      {isDev && phase === 'idle' && !disabled && (
        <button
          type="button"
          onClick={() => setPhase('web')}
          className="w-full mt-2 py-2 text-xs font-semibold"
          style={{ color: 'var(--text-muted)' }}
        >
          Uji lapis 2 (khusus dev)
        </button>
      )}

      {phase === 'web' && (
        <WebQrOverlay
          onDetected={(code) => {
            setPhase('idle');
            onDetected(code);
          }}
          onFailed={(reason) => {
            setPhase('idle');
            onNoCamera(reason);
          }}
          onClose={() => setPhase('idle')}
        />
      )}
    </>
  );
}
