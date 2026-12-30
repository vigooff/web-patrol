
'use client';

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { Topbar } from '@/components/layout/Topbar';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusBadge } from '@/components/ui/StatusBadge';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Circle, MapPin, Clock, Ruler } from 'lucide-react';

const PatrolReplayMap = dynamic(() => import('@/components/maps/PatrolReplayMap'), { ssr: false });

interface PatrolDetail {
  id: string;
  user_id: string;
  location_id: string;
  status: string;
  start_time: string;
  end_time: string | null;
  total_distance_meters: number | null;
  review_status: 'none' | 'pending' | 'reviewed';
  review_reasons: string[] | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  logs: Array<{
    id: string;
    checkpoint_id: string;
    checkpoint_name: string;
    scanned_at: string;
    latitude: string | null;
    longitude: string | null;
    is_valid: boolean;
  }>;
  tracks: Array<{
    id: string;
    latitude: string;
    longitude: string;
    recorded_at: string;
  }>;
}

const reviewReasonLabels: Record<string, string> = {
  no_checkpoint: 'Tidak ada checkpoint',
  no_scan: 'Tidak ada scan',
  incomplete: 'Patroli tidak lengkap',
  invalid_scan: 'Scan tidak valid',
};

export default function PatrolDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [patrol, setPatrol] = useState<PatrolDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [roleSlug, setRoleSlug] = useState<string | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewNote, setReviewNote] = useState('');

  useEffect(() => {
    fetch(`/api/v1/patrols/${id}`)
      .then((r) => r.json())
      .then((res) => {
        if (res.success) setPatrol(res.data);
      })
      .finally(() => setIsLoading(false));
  }, [id]);

  useEffect(() => {
    fetch('/api/v1/users/me/role')
      .then((r) => r.json())
      .then((res) => {
        if (res.success) setRoleSlug(res.data.slug);
      })
      .catch((err) => {
        console.error('Gagal mengambil role:', err);
      });
  }, []);

  async function handleReview() {
    if (!patrol || isReviewing) return;

    setIsReviewing(true);

    try {
      const res = await fetch(`/api/v1/patrols/${id}/review`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          review_note: reviewNote.trim() || undefined,
        }),
      });

      const result = await res.json();

      if (!res.ok || !result.success) {
        alert(result.error ?? 'Gagal meninjau patroli');
        return;
      }

      setPatrol((prev) =>
        prev
          ? {
              ...prev,
              review_status: 'reviewed',
              reviewed_by: result.data.reviewed_by,
              reviewed_at: result.data.reviewed_at,
              review_note: result.data.review_note,
            }
          : prev,
      );

      setReviewNote('');
    } catch {
      alert('Terjadi kesalahan saat mengirim review');
    } finally {
      setIsReviewing(false);
    }
  }

  function formatTime(ts: string) {
    return new Date(ts).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatDate(ts: string) {
    return new Date(ts).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  const isOngoing = patrol?.status === 'ongoing';

  if (isLoading) {
    return (
      <div>
        <Topbar />
        <div
          className="h-96 rounded-3xl animate-pulse mt-6"
          style={{ background: 'var(--bg-card-soft)' }}
        />
      </div>
    );
  }

  if (!patrol) {
    return (
      <div>
        <Topbar />
        <p className="mt-10 text-center" style={{ color: 'var(--text-muted)' }}>
          Sesi patroli tidak ditemukan
        </p>
      </div>
    );
  }

  const doneCount = patrol.logs.filter((l) => l.is_valid).length;
  const totalCount = patrol.logs.length;
  const completion = totalCount > 0
    ? Math.round((doneCount / totalCount) * 100)
    : 0;

  return (
    <div>
      <Topbar />

      <PageHeader
        title={`Patroli ${patrol.id.slice(0, 8).toUpperCase()}`}
        description={`${formatDate(patrol.start_time)} · ${formatTime(patrol.start_time)}`}
        action={
          <div className="flex items-center gap-3">
            <StatusBadge
              label={isOngoing ? 'Berlangsung' : 'Selesai'}
              bg={isOngoing ? 'var(--status-info-bg)' : 'var(--status-success-bg)'}
              text={isOngoing ? 'var(--status-info-text)' : 'var(--status-success-text)'}
            />

            <Link
              href="/dashboard/patrol"
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <ArrowLeft size={16} />
              Kembali
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-[1fr_1.3fr] gap-6">
        {/* LEFT — Info & checkpoint list */}
        <div className="flex flex-col gap-4">

         {/* Review Status */}
<div
  className="rounded-3xl p-6"
  style={{
    background: 'var(--bg-card)',
    border: '1px solid var(--border-subtle)',
  }}
>
  <div className="flex items-center gap-2 mb-3">
    <span
      className="text-sm font-bold px-3 py-1 rounded-full"
      style={{
        background:
          patrol.review_status === 'pending'
            ? 'var(--status-warning-bg)'
            : 'var(--status-success-bg)',
        color:
          patrol.review_status === 'pending'
            ? 'var(--status-warning-text)'
            : 'var(--status-success-text)',
      }}
    >
      {patrol.review_status === 'pending'
        ? 'Perlu ditinjau'
        : patrol.review_status === 'reviewed'
          ? 'Sudah ditinjau'
          : 'Tidak perlu ditinjau'}
    </span>
  </div>

  {/* Bagian alasan, tombol review, dan catatan tetap seperti sebelumnya */}

              {patrol.review_status === 'pending' && patrol.review_reasons && (
                <div className="flex flex-wrap gap-2">
                  {patrol.review_reasons.map((reason) => (
                    <span
                      key={reason}
                      className="text-xs px-2.5 py-1 rounded-lg"
                      style={{
                        background: 'var(--status-warning-bg)',
                        color: 'var(--status-warning-text)',
                      }}
                    >
                      {reviewReasonLabels[reason] ?? reason}
                    </span>
                  ))}
                </div>
              )}

              {patrol.review_status === 'pending' && roleSlug === 'superadmin' && (
                <div className="mt-4">
                  <textarea
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Catatan review (opsional)"
                    maxLength={2000}
                    rows={3}
                    className="w-full rounded-xl p-3 text-sm outline-none resize-none"
                    style={{
                      background: 'var(--bg-card-soft)',
                      border: '1px solid var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  />

                  <button
                    type="button"
                    onClick={handleReview}
                    disabled={isReviewing}
                    className="mt-3 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                    style={{ background: 'var(--accent-black)' }}
                  >
                    <CheckCircle2 size={16} />
                    {isReviewing ? 'Menyimpan...' : 'Tandai sudah ditinjau'}
                  </button>
                </div>
              )}

              {patrol.review_status === 'reviewed' && (
                <div className="text-sm" style={{ color: 'var(--text-muted)' }}>
                  <p>
                    Ditinjau pada:{' '}
                    {patrol.reviewed_at
                      ? formatDate(patrol.reviewed_at)
                      : '-'}
                  </p>

                  {patrol.review_note && (
                    <p className="mt-2">{patrol.review_note}</p>
                  )}
                </div>
              )}
            </div>


          {/* Stats */}
          <div
            className="rounded-3xl p-6"
            style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <h3 className="text-sm font-bold mb-4">Ringkasan Patroli</h3>

            <div className="grid grid-cols-2 gap-4">
              {[
                {
                  icon: Clock,
                  label: 'Mulai',
                  value: formatTime(patrol.start_time),
                },
                {
                  icon: Clock,
                  label: 'Selesai',
                  value: patrol.end_time ? formatTime(patrol.end_time) : '-',
                },
                {
                  icon: MapPin,
                  label: 'Checkpoint',
                  value: `${doneCount}/${totalCount} (${completion}%)`,
                },
                {
                  icon: Ruler,
                  label: 'Jarak',
                  value: patrol.total_distance_meters
                    ? `${patrol.total_distance_meters}m`
                    : '-',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl p-3"
                  style={{ background: 'var(--bg-card-soft)' }}
                >
                  <p
                    className="text-xs mb-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {item.label}
                  </p>
                  <p className="text-sm font-bold">{item.value}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Checkpoint logs */}
          {patrol.logs.length > 0 && (
            <div
              className="rounded-3xl p-6"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <h3 className="text-sm font-bold mb-4">Log Checkpoint</h3>

              <div className="flex flex-col gap-3">
                {patrol.logs.map((log) => (
                  <div key={log.id} className="flex items-center gap-3">
                    {log.is_valid ? (
                      <CheckCircle2
                        size={17}
                        color="var(--status-success-text)"
                      />
                    ) : (
                      <Circle
                        size={17}
                        color="var(--status-warning-text)"
                      />
                    )}

                    <div className="flex-1">
                      <p className="text-sm font-semibold">
                        {log.checkpoint_name}
                      </p>

                      <p
                        className="text-xs"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {formatTime(log.scanned_at)}
                        {!log.is_valid && ' · GPS di luar radius'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* GPS tracks summary */}
          <div
            className="rounded-2xl px-5 py-3"
            style={{ background: 'var(--bg-card-soft)' }}
          >
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Total titik GPS terekam:{' '}
              <span className="font-bold">{patrol.tracks.length}</span>
            </p>
          </div>
        </div>

        {/* RIGHT — Replay map */}
        <div
          className="rounded-3xl p-6"
          style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
          }}
        >
          <h3 className="text-sm font-bold mb-4">Replay Rute GPS</h3>

          {patrol.tracks.length > 0 ? (
            <PatrolReplayMap
              tracks={patrol.tracks}
              logs={patrol.logs}
              height="500px"
            />
          ) : (
            <div
              className="rounded-2xl flex items-center justify-center"
              style={{
                height: '500px',
                background: 'var(--bg-card-soft)',
              }}
            >
              <div className="text-center">
                <MapPin
                  size={28}
                  color="var(--text-muted)"
                  className="mx-auto mb-2"
                />

                <p
                  className="text-sm"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {isOngoing
                    ? 'GPS track akan muncul saat patroli berlangsung'
                    : 'Tidak ada data GPS untuk sesi ini'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
