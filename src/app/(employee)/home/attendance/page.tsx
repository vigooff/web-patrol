'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Camera, MapPin, CheckCircle2, Clock, AlertCircle } from 'lucide-react';
import { useFetch } from '@/lib/hooks/useFetch';
import { PhotoCapture } from '@/components/ui/PhotoCapture';
import { getVerifiedPosition, type BridgePosition } from '@/lib/native/geolocation';
import { haversineDistance } from '@/lib/utils/geo';
import { isNativePlatform } from '@/lib/utils/platform';
import { isForgottenCheckOut, isWithinDays, MAX_OPEN_HOURS } from '@/lib/utils/attendance';

interface TodayAttendance {
  id: string;
  status: string;
  check_in_time: string | null;
  check_out_time: string | null;
  work_hours: string | null;
  is_fake_gps: boolean;
  location_id: string;
}

interface AttendanceHistory {
  id: string;
  date: string;
  status: string;
  check_in_time: string | null;
  check_out_time: string | null;
  work_hours: string | null;
}

interface Location {
  id: string;
  name: string;
  latitude: string;
  longitude: string;
  radius_meters: number | null;
  is_active?: boolean | null;
}

const statusLabel: Record<string, string> = {
  present: 'Hadir',
  sick:    'Sakit',
  leave:   'Izin',
  absent:  'Alpa',
};

const statusColor: Record<string, string> = {
  present: 'var(--status-success-text)',
  sick:    'var(--status-warning-text)',
  leave:   'var(--status-info-text)',
  absent:  'var(--status-danger-text)',
};

function formatTime(ts: string | null) {
  if (!ts) return '--:--';
  return new Date(ts).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

// Sertakan penyebab asli supaya bisa dilacak
function gpsErrorText(err: unknown) {
  const reason = (err as { message?: string })?.message ?? 'tidak diketahui';
  return `Lokasi belum bisa didapat (${reason}). Silakan coba lagi.`;
}

export default function EmployeeAttendancePage() {
  const { data: today,   refetch: refetchToday } = useFetch<TodayAttendance | null>('/api/v1/attendance/today');
  const { data: history, refetch: refetchHistory } = useFetch<AttendanceHistory[]>('/api/v1/attendance/history');
  const { data: locations }                       = useFetch<Location[]>('/api/v1/locations');
  const { data: access }                          = useFetch<{ web_allowed: boolean }>('/api/v1/attendance/access');

  const [isProcessing, setIsProcessing] = useState(false);
  const [message, setMessage]           = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [currentPos, setCurrentPos]     = useState<BridgePosition | null>(null);
  const [photoBase64, setPhotoBase64]   = useState<string>('placeholder');
  const [photoUrl,    setPhotoUrl]      = useState<string>('');
  const [selectedLocId, setSelectedLocId] = useState<string | null>(null); // null = otomatis terdekat

  const [gpsFailed, setGpsFailed]       = useState(false);

  // Posisi awal lewat jalur yang sama dengan check-in, bisa diulang
  const loadPosition = useCallback(() => {
    getVerifiedPosition()
      .then((pos) => {
        setCurrentPos(pos);
        if (pos.isMockLocation) {
          setMessage({ type: 'error', text: 'Lokasi palsu terdeteksi. Matikan aplikasi fake GPS sebelum absen.' });
        }
      })
      .catch((err) => {
        setGpsFailed(true);
        setMessage({ type: 'error', text: gpsErrorText(err) });
      });
  }, []);

  useEffect(() => {
    loadPosition();
  }, [loadPosition]);

  // Browser tanpa izin admin: tampilkan kunci. Server tetap menolak walau tampilan ini dilewati.
  const webBlocked = !!access && !access.web_allowed && !isNativePlatform();

  const isCheckedIn  = !!today?.check_in_time;
  const isCheckedOut = !!today?.check_out_time;
  const isForgotten  = !!today && isForgottenCheckOut(today);
  // Absen lupa check-out di hari sebelumnya (7 hari terakhir), selain yang sedang tampil di kartu
  const forgottenPrev = history?.find(
    (h) => h.id !== today?.id && isForgottenCheckOut(h) && isWithinDays(h.check_in_time, 7),
  );

  // Pilih lokasi aktif TERDEKAT dari posisi user (bukan locations[0])
  const nearest = useMemo<{ loc: Location; distance: number | null } | null>(() => {
    const active = (locations ?? []).filter((l) => l.is_active !== false);
    if (active.length === 0) return null;
    if (!currentPos) return { loc: active[0], distance: null };

    const { latitude, longitude } = currentPos.coords;
    let best = active[0];
    let bestDist = Infinity;
    for (const l of active) {
      const d = haversineDistance(latitude, longitude, Number(l.latitude), Number(l.longitude));
      if (d < bestDist) {
        best = l;
        bestDist = d;
      }
    }
    return { loc: best, distance: Math.round(bestDist) };
  }, [locations, currentPos]);

  const activeLocs = useMemo(
  () => (locations ?? []).filter((l) => l.is_active !== false),
  [locations],
);

// Sesudah check-in, acuannya selalu lokasi tempat check-in
const checkInLoc = isCheckedIn ? locations?.find((l) => l.id === today?.location_id) : undefined;
const defaultLoc = checkInLoc ?? activeLocs.find((l) => l.id === selectedLocId) ?? nearest?.loc;

const distanceToLoc =
  defaultLoc && currentPos
    ? Math.round(
        haversineDistance(
          currentPos.coords.latitude,
          currentPos.coords.longitude,
          Number(defaultLoc.latitude),
          Number(defaultLoc.longitude),
        ),
      )
    : null;

const radiusOfLoc = defaultLoc?.radius_meters ?? 100;

  async function handleCheckIn() {
    if (!defaultLoc) {
      setMessage({ type: 'error', text: 'Tidak ada lokasi terdaftar. Hubungi admin.' });
      return;
    }

    setIsProcessing(true);
    setMessage(null);

    let pos: BridgePosition;
    try {
      pos = await getVerifiedPosition();
      setCurrentPos(pos);
    } catch (err) {
      setMessage({ type: 'error', text: gpsErrorText(err) });
      setIsProcessing(false);
      return;
    }

    try {
      const res = await fetch('/api/v1/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location_id:  defaultLoc.id,
          latitude:     pos.coords.latitude,
          longitude:    pos.coords.longitude,
          photo_base64: photoBase64,
          device_info: {
            is_mock_location: pos.isMockLocation ?? false,
            accuracy_meters:  pos.coords.accuracy,
            source:           isNativePlatform() ? 'app' : 'web',
          },
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setMessage({ type: 'error', text: data.error ?? 'Gagal check-in' });
        return;
      }

      setMessage({
        type: 'success',
        text: data.data.warning
          ? `Check-in berhasil. Peringatan: ${data.data.warning}`
          : `Check-in berhasil! Jarak dari lokasi: ${data.data.distance_from_location}m`,
      });
      refetchToday();
      refetchHistory();

    } catch {
      setMessage({ type: 'error', text: 'Terjadi kesalahan jaringan' });
    } finally {
      setIsProcessing(false);
    }
  }

  async function handleCheckOut() {
    if (!today?.id) return;

    setIsProcessing(true);
    setMessage(null);

    let pos: BridgePosition;
    try {
      pos = await getVerifiedPosition();
      setCurrentPos(pos);
    } catch (err) {
      setMessage({ type: 'error', text: gpsErrorText(err) });
      setIsProcessing(false);
      return;
    }

    try {
      const res = await fetch('/api/v1/attendance/check-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attendance_id: today.id,
          latitude:      pos.coords.latitude,
          longitude:     pos.coords.longitude,
          device_info: {
            is_mock_location: pos.isMockLocation ?? false,
            accuracy_meters:  pos.coords.accuracy,
            source:           isNativePlatform() ? 'app' : 'web',
          },
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setMessage({ type: 'error', text: data.error ?? 'Gagal check-out' });
        return;
      }

      setMessage({
        type: 'success',
        text: data.data.warning
          ? `Check-out berhasil. ${data.data.warning}`
          : `Check-out berhasil! Total jam kerja: ${Number(data.data.work_hours).toFixed(1)} jam`,
      });
      refetchToday();
      refetchHistory();

    } catch {
      setMessage({ type: 'error', text: 'Terjadi kesalahan jaringan' });
    } finally {
      setIsProcessing(false);
    }
  }

  if (webBlocked) {
    return (
      <div>
        <h1 className="text-xl font-extrabold mb-1">Presensi</h1>
        <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)' }}>
          Riwayat dan status kehadiran Anda
        </p>
        <div
          className="flex items-start gap-2 px-4 py-4 rounded-2xl"
          style={{ background: 'var(--status-warning-bg)' }}
        >
          <AlertCircle size={15} color="var(--status-warning-text)" className="shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-bold" style={{ color: 'var(--status-warning-text)' }}>
              Absen hanya lewat aplikasi Android
            </p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--status-warning-text)' }}>
              Akun Anda belum diizinkan absen lewat browser. Gunakan aplikasi Android, atau minta
              admin mengaktifkan izin absen via browser (mis. untuk pengguna iPhone).
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-xl font-extrabold mb-1">Presensi</h1>
      <p className="text-sm mb-6" style={{ color: 'var(--text-secondary)' }}>
        Riwayat dan status kehadiran Anda
      </p>

      {forgottenPrev && (
        <div
          className="flex items-start gap-2 px-4 py-3 rounded-2xl mb-4"
          style={{ background: 'var(--status-warning-bg)' }}
        >
          <AlertCircle size={15} color="var(--status-warning-text)" className="shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-bold" style={{ color: 'var(--status-warning-text)' }}>
              Ada absen yang belum check-out
            </p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--status-warning-text)' }}>
              Absen {forgottenPrev.date} (check-in {formatTime(forgottenPrev.check_in_time)}) tidak
              di-check-out dalam {MAX_OPEN_HOURS} jam dan ditandai untuk ditinjau admin. Anda tetap
              bisa check-in seperti biasa. Hubungi supervisor bila perlu koreksi.
            </p>
          </div>
        </div>
      )}

      {/* Status hari ini */}
      <div
        className="rounded-3xl p-6 mb-6"
        style={{ background: 'linear-gradient(135deg, var(--gradient-pink-start), var(--gradient-blue-end))' }}
      >
        <div className="flex items-center gap-1.5 mb-2">
          <MapPin size={14} color="var(--text-secondary)" />
          <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
            {defaultLoc?.name ?? 'Memuat lokasi...'}
          </p>
        </div>

        {isCheckedIn ? (
          <>
            <h2 className="text-lg font-bold mb-3">
              {isCheckedOut ? 'Selesai Bertugas' : isForgotten ? 'Lupa Check-out, perlu ditinjau' : 'Sedang Bertugas'}
            </h2>
            <div className="flex gap-6 mb-4">
              <div>
                <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Masuk</p>
                <p className="text-base font-bold">{formatTime(today?.check_in_time)}</p>
              </div>
              {isCheckedOut && (
                <div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Keluar</p>
                  <p className="text-base font-bold">{formatTime(today?.check_out_time)}</p>
                </div>
              )}
              {today?.work_hours && (
                <div>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Jam Kerja</p>
                  <p className="text-base font-bold">{Number(today.work_hours).toFixed(1)}j</p>
                </div>
              )}
            </div>

            {!isCheckedOut && !isForgotten && distanceToLoc !== null && (
              <p
                className="text-xs font-semibold mb-3"
                style={{
                  color: distanceToLoc <= radiusOfLoc
                    ? 'var(--status-success-text)'
                    : 'var(--status-danger-text)',
                }}
              >
                Jarak ke lokasi: {distanceToLoc}m (radius {radiusOfLoc}m)
              </p>
            )}

            {!isCheckedOut && !isForgotten && (
              <button
                onClick={handleCheckOut}
                disabled={isProcessing}
                className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl text-sm font-bold text-white disabled:opacity-60"
                style={{ background: 'var(--accent-black)' }}
              >
                <Camera size={17} />
                {isProcessing ? 'Memproses...' : 'Check-out Sekarang'}
              </button>
            )}
          </>
        ) : (
          <>
            <h2 className="text-lg font-bold mb-1">Belum Check-in</h2>
            <p className="text-xs mb-1" style={{ color: 'var(--text-secondary)' }}>
              {currentPos
                ? `GPS aktif — Akurasi: ±${Math.round(currentPos.coords.accuracy)}m`
                : gpsFailed ? 'Lokasi belum didapat' : 'Mendapatkan lokasi GPS...'}
            </p>
            {gpsFailed && !currentPos && (
              <button
                onClick={() => { setGpsFailed(false); setMessage(null); loadPosition(); }}
                className="mb-3 text-xs font-bold underline">
                Coba lagi
              </button>
            )}
            {defaultLoc && distanceToLoc !== null && (
              <p
                className="text-xs font-semibold mb-3"
                style={{
                  color: distanceToLoc <= radiusOfLoc
                    ? 'var(--status-success-text)'
                    : 'var(--status-danger-text)',
                }}
              >
                Jarak ke lokasi: {distanceToLoc}m (radius {radiusOfLoc}m)
              </p>
            )}
            {activeLocs.length > 1 && (
  <select
    value={defaultLoc?.id ?? ''}
    onChange={(e) => setSelectedLocId(e.target.value)}
    className="w-full mb-3 px-3 py-2 rounded-xl text-xs font-semibold"
    style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
  >
    {activeLocs.map((l) => (
      <option key={l.id} value={l.id}>{l.name}</option>
    ))}
  </select>
)}
            <div className="mb-4 w-full">
              <PhotoCapture
                label="Ambil Selfie untuk Check-in"
                onPhotoReady={(url) => setPhotoUrl(url)}
                onPhotoBase64={(b64) => setPhotoBase64(b64)}
              />
            </div>
            <button
              onClick={handleCheckIn}
              disabled={isProcessing || !currentPos}
              className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl text-sm font-bold text-white disabled:opacity-60"
              style={{ background: 'var(--accent-black)' }}
            >
              <Camera size={17} />
              {isProcessing ? 'Memproses...' : 'Check-in Sekarang'}
            </button>
          </>
        )}

        {/* Pesan sukses/error */}
        {message && (
          <div
            className="mt-3 flex items-start gap-2 px-4 py-3 rounded-2xl"
            style={{
              background: message.type === 'success' ? 'var(--status-success-bg)' : 'var(--status-danger-bg)',
            }}
          >
            {message.type === 'success'
              ? <CheckCircle2 size={15} color="var(--status-success-text)" className="shrink-0 mt-0.5" />
              : <AlertCircle  size={15} color="var(--status-danger-text)"  className="shrink-0 mt-0.5" />
            }
            <p
              className="text-xs font-semibold"
              style={{ color: message.type === 'success' ? 'var(--status-success-text)' : 'var(--status-danger-text)' }}
            >
              {message.text}
            </p>
          </div>
        )}
      </div>

      {/* Riwayat */}
      <div
        className="rounded-3xl p-5"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border-subtle)' }}
      >
        <h3 className="text-sm font-bold mb-4">Riwayat Presensi</h3>
        {history && history.length > 0 ? (
          <div className="flex flex-col gap-4">
            {history.slice(0, 10).map((h) => (
              <div key={h.id} className="flex items-center gap-3">
                <CheckCircle2 size={18} color={statusColor[h.status] ?? 'var(--text-muted)'} />
                <div className="flex-1">
                  <p className="text-sm font-semibold">{h.date}</p>
                  <p className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                    {formatTime(h.check_in_time)} — {formatTime(h.check_out_time)}
                    {h.work_hours ? ` · ${Number(h.work_hours).toFixed(1)}j` : ''}
                    {isForgottenCheckOut(h) ? ' · perlu ditinjau' : ''}
                  </p>
                </div>
                <span className="text-xs font-bold" style={{ color: statusColor[h.status] }}>
                  {statusLabel[h.status] ?? h.status}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-center py-4" style={{ color: 'var(--text-muted)' }}>
            Belum ada riwayat presensi
          </p>
        )}
      </div>
    </div>
  );
}