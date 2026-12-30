
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { Topbar } from '@/components/layout/Topbar';
import {
  Plus,
  Pencil,
  Trash2,
  Printer,
  ArrowLeft,
  X,
  RefreshCw,
  QrCode,
} from 'lucide-react';

interface Location {
  id: string;
  name: string;
  code: string;
}

interface Checkpoint {
  id: string;
  location_id: string;
  name: string;
  qr_code: string;
  latitude: string | null;
  longitude: string | null;
  order_index: number;
}

interface CheckpointForm {
  name: string;
  latitude: string;
  longitude: string;
  order_index: string;
}

const initialForm: CheckpointForm = {
  name: '',
  latitude: '',
  longitude: '',
  order_index: '0',
};

export default function CheckpointsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const locationId = params.id;

  const [location, setLocation] = useState<Location | null>(null);
  const [checkpoints, setCheckpoints] = useState<Checkpoint[]>([]);
  const [qrImages, setQrImages] = useState<Record<string, string>>({});

  const [form, setForm] = useState<CheckpointForm>(initialForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const [locationResponse, checkpointResponse] = await Promise.all([
        fetch(`/api/v1/locations/${locationId}`),
        fetch(`/api/v1/locations/${locationId}/checkpoints`),
      ]);

      const locationResult = await locationResponse.json();
      const checkpointResult = await checkpointResponse.json();

      if (!locationResponse.ok || !locationResult.success) {
        throw new Error(
          locationResult.error || 'Gagal mengambil data lokasi',
        );
      }

      if (!checkpointResponse.ok || !checkpointResult.success) {
        throw new Error(
          checkpointResult.error || 'Gagal mengambil data checkpoint',
        );
      }

      setLocation(locationResult.data);
      setCheckpoints(checkpointResult.data || []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Terjadi kesalahan',
      );
    } finally {
      setLoading(false);
    }
  }, [locationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    let cancelled = false;

    async function generateQRCodes() {
      try {
        const entries = await Promise.all(
          checkpoints.map(async (checkpoint) => {
            const image = await QRCode.toDataURL(checkpoint.qr_code, {
              width: 240,
              margin: 2,
              errorCorrectionLevel: 'H',
            });

            return [checkpoint.id, image] as const;
          }),
        );

        if (!cancelled) {
          setQrImages(Object.fromEntries(entries));
        }
      } catch {
        if (!cancelled) {
          setError('Gagal membuat gambar QR checkpoint');
        }
      }
    }

    generateQRCodes();

    return () => {
      cancelled = true;
    };
  }, [checkpoints]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(initialForm);
    setShowForm(true);
    setError('');
    setSuccess('');
  };

  const openEditForm = (checkpoint: Checkpoint) => {
    setEditingId(checkpoint.id);
    setForm({
      name: checkpoint.name,
      latitude: checkpoint.latitude ?? '',
      longitude: checkpoint.longitude ?? '',
      order_index: String(checkpoint.order_index ?? 0),
    });
    setShowForm(true);
    setError('');
    setSuccess('');
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(initialForm);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');

    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const orderIndex = Number(form.order_index);

    if (
      !form.name.trim() ||
      form.latitude.trim() === '' ||
      form.longitude.trim() === '' ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isInteger(orderIndex) ||
      orderIndex < 0
    ) {
      setError('Periksa kembali nama, koordinat, dan urutan checkpoint.');
      setSaving(false);
      return;
    }

    const payload = {
      name: form.name.trim(),
      latitude,
      longitude,
      order_index: orderIndex,
    };

    try {
      const url = editingId
        ? `/api/v1/locations/${locationId}/checkpoints/${editingId}`
        : `/api/v1/locations/${locationId}/checkpoints`;

      const response = await fetch(url, {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          typeof result.error === 'string'
            ? result.error
            : 'Gagal menyimpan checkpoint',
        );
      }

      closeForm();
      setSuccess(
        editingId
          ? 'Checkpoint berhasil diperbarui.'
          : 'Checkpoint berhasil ditambahkan.',
      );

      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Terjadi kesalahan',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (checkpoint: Checkpoint) => {
    const confirmed = window.confirm(
      `Yakin ingin menghapus checkpoint "${checkpoint.name}"?`,
    );

    if (!confirmed) return;

    setError('');
    setSuccess('');

    try {
      const response = await fetch(
        `/api/v1/locations/${locationId}/checkpoints/${checkpoint.id}`,
        { method: 'DELETE' },
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          typeof result.error === 'string'
            ? result.error
            : 'Gagal menghapus checkpoint',
        );
      }

      setSuccess('Checkpoint berhasil dihapus.');
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Terjadi kesalahan',
      );
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-[var(--background)]">
      <div className="print:hidden">
        <Topbar />
      </div>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 print:hidden">
          <div>
            <button
              type="button"
              onClick={() => router.push(`/dashboard/locations/${locationId}`)}
              className="mb-3 flex items-center gap-2 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
            >
              <ArrowLeft size={16} />
              Kembali ke Detail Lokasi
            </button>

            <h1 className="text-2xl font-bold text-[var(--foreground)]">
              Kelola Checkpoint
            </h1>

            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              {location?.name || 'Memuat lokasi...'}
              {location?.code ? ` (${location.code})` : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
            >
              <RefreshCw size={16} />
              Refresh
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={checkpoints.length === 0}
              className="flex items-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
            >
              <Printer size={16} />
              Cetak QR
            </button>

            <button
              type="button"
              onClick={openAddForm}
              className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <Plus size={16} />
              Tambah Checkpoint
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 print:hidden">
            {error}
          </div>
        )}

        {success && (
          <div className="mb-4 rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm text-green-700 print:hidden">
            {success}
          </div>
        )}

        {showForm && (
          <section className="mb-6 rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 print:hidden">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-semibold text-[var(--foreground)]">
                {editingId ? 'Edit Checkpoint' : 'Tambah Checkpoint'}
              </h2>

              <button
                type="button"
                onClick={closeForm}
                className="rounded-lg p-2 hover:bg-[var(--muted)]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm font-medium">
                  Nama Checkpoint
                </label>
                <input
                  required
                  minLength={2}
                  maxLength={255}
                  value={form.name}
                  onChange={(e) =>
                    setForm({ ...form, name: e.target.value })
                  }
                  placeholder="Contoh: Pintu Utama"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Latitude
                </label>
                <input
                  required
                  type="number"
                  step="any"
                  min="-90"
                  max="90"
                  value={form.latitude}
                  onChange={(e) =>
                    setForm({ ...form, latitude: e.target.value })
                  }
                  placeholder="-8.123456"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Longitude
                </label>
                <input
                  required
                  type="number"
                  step="any"
                  min="-180"
                  max="180"
                  value={form.longitude}
                  onChange={(e) =>
                    setForm({ ...form, longitude: e.target.value })
                  }
                  placeholder="112.123456"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium">
                  Urutan Checkpoint
                </label>
                <input
                  required
                  type="number"
                  min="0"
                  step="1"
                  value={form.order_index}
                  onChange={(e) =>
                    setForm({ ...form, order_index: e.target.value })
                  }
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
                />
              </div>

              <div className="flex items-end gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>

                <button
                  type="button"
                  onClick={closeForm}
                  className="rounded-lg border border-[var(--border)] px-5 py-2 text-sm font-medium"
                >
                  Batal
                </button>
              </div>
            </form>
          </section>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-[var(--muted-foreground)]">
            Memuat checkpoint...
          </div>
        ) : checkpoints.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] px-6 py-16 text-center">
            <QrCode
              size={40}
              className="mx-auto mb-3 text-[var(--muted-foreground)]"
            />
            <h2 className="font-semibold text-[var(--foreground)]">
              Belum ada checkpoint
            </h2>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Tambahkan checkpoint untuk lokasi ini.
            </p>
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {checkpoints.map((checkpoint) => (
              <article
                key={checkpoint.id}
                className="checkpoint-card overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)]"
              >
                <div className="border-b border-[var(--border)] p-4 print:border-black">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                        Checkpoint #{checkpoint.order_index}
                      </p>
                      <h2 className="mt-1 font-semibold text-[var(--foreground)]">
                        {checkpoint.name}
                      </h2>
                    </div>

                    <div className="flex gap-1 print:hidden">
                      <button
                        type="button"
                        onClick={() => openEditForm(checkpoint)}
                        title="Edit checkpoint"
                        className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                      >
                        <Pencil size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDelete(checkpoint)}
                        title="Hapus checkpoint"
                        className="rounded-lg p-2 text-red-600 hover:bg-red-50"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-center p-5">
                  {qrImages[checkpoint.id] ? (
                    <img
                      src={qrImages[checkpoint.id]}
                      alt={`QR Code ${checkpoint.name}`}
                      className="h-48 w-48 object-contain"
                    />
                  ) : (
                    <div className="flex h-48 w-48 items-center justify-center text-sm text-[var(--muted-foreground)]">
                      Membuat QR...
                    </div>
                  )}

                  <p className="mt-3 text-center text-xs text-[var(--muted-foreground)]">
                    Scan QR untuk checkpoint ini
                  </p>

                  <code className="mt-2 max-w-full break-all rounded bg-[var(--muted)] px-3 py-2 text-center text-xs text-[var(--foreground)]">
                    {checkpoint.qr_code}
                  </code>

                  <div className="mt-3 w-full text-center text-xs text-[var(--muted-foreground)]">
                    <p>Latitude: {checkpoint.latitude ?? '-'}</p>
                    <p>Longitude: {checkpoint.longitude ?? '-'}</p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>

      <style jsx global>{`
        @media print {
          @page {
            size: A4;
            margin: 12mm;
          }

          body {
            background: white !important;
            color: black !important;
          }

          .checkpoint-card {
            break-inside: avoid;
            border: 1px solid #999 !important;
            background: white !important;
          }

          main {
            max-width: none !important;
            padding: 0 !important;
          }

          img {
            print-color-adjust: exact;
            -webkit-print-color-adjust: exact;
          }
        }
      `}</style>
    </div>
  );
}
