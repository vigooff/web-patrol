'use client';

import { useRef, useState } from 'react';
import { Camera, X, CheckCircle2 } from 'lucide-react';
import { SelfieCamera } from '@/components/ui/SelfieCamera';
import { ensureCameraPermission, PESAN_IZIN_KAMERA } from '@/lib/native/camera';

interface PhotoCaptureProps {
  onPhotoReady: (url: string) => void;
  label?: string;
  facing?: 'user' | 'environment';
}

// Foto kamera bisa belasan MB; kecilkan ke maksimal 1280px sebelum diunggah
async function kecilkanFoto(file: File): Promise<File> {
  const gambar = await createImageBitmap(file);
  const skala = Math.min(1, 1280 / Math.max(gambar.width, gambar.height));
  const kanvas = document.createElement('canvas');
  kanvas.width = Math.round(gambar.width * skala);
  kanvas.height = Math.round(gambar.height * skala);
  kanvas.getContext('2d')!.drawImage(gambar, 0, 0, kanvas.width, kanvas.height);
  const blob = await new Promise<Blob | null>((ok) => kanvas.toBlob(ok, 'image/jpeg', 0.8));
  return blob ? new File([blob], 'foto.jpg', { type: 'image/jpeg' }) : file;
}

export function PhotoCapture({ onPhotoReady, label = 'Ambil Foto Bukti', facing = 'environment' }: PhotoCaptureProps) {
  const inputRef    = useRef<HTMLInputElement>(null);
  const [preview,   setPreview]   = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isDone,    setIsDone]    = useState(false);

  const [showSelfie, setShowSelfie] = useState(false);

  async function bukaKamera() {
    if (!(await ensureCameraPermission())) {
      alert(PESAN_IZIN_KAMERA);
      return;
    }
    if (facing === 'user') setShowSelfie(true);
    else inputRef.current?.click();
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) upload(file);
  }

  async function upload(file: File) {
    setIsLoading(true);

    try {
      // Buat preview lokal
      const localUrl = URL.createObjectURL(file);
      setPreview(localUrl);

      // Upload ke server
      const formData = new FormData();
      formData.append('file', await kecilkanFoto(file));

      const res  = await fetch('/api/v1/upload', { method: 'POST', body: formData });
      const data = await res.json();

      if (!data.success) {
        setPreview(null);
        alert(data.error ?? 'Upload foto gagal');
      } else {
        onPhotoReady(data.data.url);

        setIsDone(true);
      }

    } catch (err) {
      console.error('Upload foto gagal:', err);
    } finally {
      setIsLoading(false);
    }
  }

  function reset() {
    onPhotoReady('');
    setPreview(null);
    setIsDone(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div>
      {showSelfie && (
        <SelfieCamera
          onCapture={(file) => { setShowSelfie(false); upload(file); }}
          onClose={() => setShowSelfie(false)}
        />
      )}

      {/* Input file tersembunyi — trigger kamera di mobile, file picker di desktop */}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture={facing}
        onChange={handleFileChange}
        className="hidden"
      />

      {preview ? (
        <div className="relative rounded-2xl overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Preview foto" className="w-full h-48 object-cover" />

          {/* Overlay saat loading */}
          {isLoading && (
            <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.5)' }}>
              <p className="text-white text-sm font-bold">Mengunggah...</p>
            </div>
          )}

          {/* Badge sukses */}
          {isDone && (
            <div className="absolute bottom-2 right-2 flex items-center gap-1.5 px-3 py-1.5 rounded-full" style={{ background: 'var(--status-success-bg)' }}>
              <CheckCircle2 size={13} color="var(--status-success-text)" />
              <span className="text-xs font-bold" style={{ color: 'var(--status-success-text)' }}>Foto tersimpan</span>
            </div>
          )}

          {/* Tombol hapus */}
          <button
            onClick={reset}
            className="absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.5)' }}
          >
            <X size={14} color="white" />
          </button>
        </div>
      ) : (
        <button
          onClick={bukaKamera}
          className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl text-sm font-semibold border-2 border-dashed"
          style={{
            background:   'var(--bg-card-soft)',
            borderColor:  'var(--border-default)',
            color:        'var(--text-secondary)',
          }}
        >
          <Camera size={18} />
          {label}
        </button>
      )}
    </div>
  );
}
