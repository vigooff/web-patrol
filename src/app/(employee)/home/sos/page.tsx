'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  Flame,
  Car,
  ShieldAlert,
  HeartPulse,
  MapPin,
  CheckCircle2,
  Loader2,
  type LucideIcon,
} from 'lucide-react';
import { getCurrentPosition, type BridgePosition } from '@/lib/native/geolocation';
import {
  submitSos,
  resumePendingSos,
  resetSosOutbox,
  subscribeSosOutbox,
  getSosOutboxSnapshot,
  getSosOutboxServerSnapshot,
  type SosCategory,
} from '@/lib/sos-outbox';

const categories: { id: SosCategory; icon: LucideIcon; label: string }[] = [
  { id: 'FIRE',     icon: Flame,       label: 'Kebakaran' },
  { id: 'ACCIDENT', icon: Car,         label: 'Kecelakaan' },
  { id: 'CRIME',    icon: ShieldAlert, label: 'Kriminal' },
  { id: 'MEDICAL',  icon: HeartPulse,  label: 'Medis' },
];

export default function EmployeeSosPage() {
  const outbox = useSyncExternalStore(
    subscribeSosOutbox,
    getSosOutboxSnapshot,
    getSosOutboxServerSnapshot,
  );

  const [selected,    setSelected]    = useState<SosCategory | null>(null);
  const [description, setDescription] = useState('');
  const [position,    setPosition]    = useState<BridgePosition | null>(null);
  const [gpsFailed,   setGpsFailed]   = useState(false);

  // Lanjutkan laporan yang sempat tertunda (misal aplikasi ditutup saat GPS belum siap).
  useEffect(() => {
    resumePendingSos();
  }, []);

  // Titik awal untuk ditampilkan; juga dipakai langsung saat laporan dikirim.
  useEffect(() => {
    let cancelled = false;
    void getCurrentPosition(
      (pos) => {
        if (cancelled) return;
        setPosition(pos);
        setGpsFailed(false);
      },
      () => {
        if (!cancelled) setGpsFailed(true);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  function handleSubmit() {
    if (!selected) return;
    submitSos({
      category: selected,
      description,
      initialPosition: position,
    });
  }

  function handleNewReport() {
    resetSosOutbox();
    setSelected(null);
    setDescription('');
  }

  const { phase, message } = outbox;

  // ── Laporan sudah terkirim ──────────────────────────────
  if (phase === 'sent' || phase === 'done') {
    return (
      <div className="flex flex-col items-center text-center py-20">
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
          style={{ background: 'var(--status-success-bg)' }}
        >
          <CheckCircle2 size={28} color="var(--status-success-text)" />
        </div>
        <p className="font-bold text-lg mb-2">Laporan Terkirim!</p>
        <p className="text-sm mb-2" style={{ color: 'var(--text-secondary)' }}>
          Tim admin telah menerima laporan darurat Anda dan akan segera merespon.
        </p>
        {phase === 'sent' && (
          <p className="text-xs mb-6 px-6" style={{ color: 'var(--text-muted)' }}>
            {message} Tetap buka aplikasi sampai selesai.
          </p>
        )}
        {phase === 'done' && (
          <button
            onClick={handleNewReport}
            className="mt-4 px-6 py-3 rounded-2xl text-sm font-bold"
            style={{ background: 'var(--bg-card-soft)' }}
          >
            Kirim Laporan Baru
          </button>
        )}
      </div>
    );
  }

  // ── Laporan tersimpan, belum terkirim ───────────────────
  if (phase === 'waiting_gps' || phase === 'sending' || phase === 'retrying') {
    return (
      <div className="flex flex-col items-center text-center py-20">
        <div
          className="w-16 h-16 rounded-full flex items-center justify-center mb-4"
          style={{ background: 'var(--status-warning-bg, #FFF1E0)' }}
        >
          <Loader2
            size={28}
            className="animate-spin"
            color="var(--status-warning-text, #B45309)"
          />
        </div>
        <p className="font-bold text-lg mb-2">Laporan Tersimpan</p>
        <p className="text-sm px-6 mb-4" style={{ color: 'var(--text-secondary)' }}>
          {message}
        </p>
        <p className="text-xs px-6" style={{ color: 'var(--text-muted)' }}>
          Jika sangat mendesak, hubungi atasan atau rekan lewat telepon sekarang.
        </p>
      </div>
    );
  }

  // ── Form (idle / failed) ────────────────────────────────
  return (
    <div>
      <div className="rounded-2xl p-4 mb-6 flex items-center gap-3" style={{ background: 'var(--status-danger-bg)' }}>
        <ShieldAlert size={20} color="var(--status-danger-text)" />
        <p className="text-sm font-bold" style={{ color: 'var(--status-danger-text)' }}>
          Gunakan hanya untuk keadaan darurat sesungguhnya
        </p>
      </div>

      <h1 className="text-xl font-extrabold mb-1">Lapor Darurat</h1>
      <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)' }}>Pilih kategori kejadian</p>

      <div className="grid grid-cols-2 gap-3 mb-6">
        {categories.map((cat) => {
          const isSelected = selected === cat.id;
          return (
            <button
              key={cat.id}
              onClick={() => setSelected(cat.id)}
              className="flex flex-col items-center gap-2 py-6 rounded-2xl"
              style={{
                background: isSelected ? 'var(--status-danger-bg)' : 'var(--bg-card)',
                border: isSelected ? '1.5px solid var(--status-danger-text)' : '1px solid var(--border-subtle)',
              }}
            >
              <cat.icon size={22} color={isSelected ? 'var(--status-danger-text)' : 'var(--text-primary)'} />
              <span className="text-xs font-bold" style={{ color: isSelected ? 'var(--status-danger-text)' : 'var(--text-primary)' }}>
                {cat.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mb-4">
        <label className="text-xs font-semibold mb-1.5 block" style={{ color: 'var(--text-secondary)' }}>
          Deskripsi Kejadian (opsional)
        </label>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Jelaskan kondisi darurat..."
          rows={4}
          className="w-full px-4 py-3.5 rounded-2xl text-sm outline-none resize-none placeholder:text-[var(--text-muted)]"
          style={{ background: 'var(--bg-card-soft)' }}
        />
      </div>

      <div className="flex items-center gap-2 px-4 py-3 rounded-2xl mb-4" style={{ background: 'var(--bg-card-soft)' }}>
        <MapPin size={16} className="shrink-0" color={position ? 'var(--status-success-text)' : 'var(--text-muted)'} />
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {position
            ? `GPS aktif: ${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)} (akurasi sekitar ${Math.round(position.coords.accuracy)} m)`
            : gpsFailed
              ? 'Lokasi belum didapat. Laporan tetap bisa dikirim dan akan terkirim otomatis begitu GPS siap.'
              : 'Mendapatkan lokasi GPS...'}
        </p>
      </div>

      {phase === 'failed' && message && (
        <p className="text-xs font-medium mb-4" style={{ color: 'var(--status-danger-text)' }}>{message}</p>
      )}

      <button
        disabled={!selected}
        onClick={handleSubmit}
        className="w-full py-4 rounded-2xl text-sm font-bold text-white disabled:opacity-40"
        style={{ background: 'var(--status-danger-text)' }}
      >
        Kirim Laporan Darurat
      </button>
    </div>
  );
}