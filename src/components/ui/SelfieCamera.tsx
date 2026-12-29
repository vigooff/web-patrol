'use client';

import { useEffect, useRef, useState } from 'react';
import { PESAN_IZIN_KAMERA } from '@/lib/native/camera';
import { kanvasKeJpeg } from '@/lib/utils/image';

interface SelfieCameraProps {
  onCapture: (file: File) => void;
  onClose: () => void;
}

// Kamera depan langsung di dalam app, tanpa pilihan galeri
export function SelfieCamera({ onCapture, onClose }: SelfieCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const sudahJepret = useRef(false); // cegah ketuk dobel = upload dobel

  useEffect(() => {
    let stream: MediaStream | null = null;
    let batal = false;

    async function buka() {
      try {
        const hasil = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1280 } },
          audio: false,
        });
        if (batal) return hasil.getTracks().forEach((t) => t.stop());
        stream = hasil;
        if (videoRef.current) videoRef.current.srcObject = hasil;
      } catch (err) {
        const ditolak = err instanceof DOMException && err.name === 'NotAllowedError';
        setError(ditolak ? PESAN_IZIN_KAMERA : 'Kamera tidak bisa dibuka di perangkat atau alamat ini.');
      }
    }
    buka();

    return () => {
      batal = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function jepret() {
    const video = videoRef.current;
    if (!video?.videoWidth || sudahJepret.current) return;
    sudahJepret.current = true;

    const skala = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const kanvas = document.createElement('canvas');
    kanvas.width = Math.round(video.videoWidth * skala);
    kanvas.height = Math.round(video.videoHeight * skala);
    kanvas.getContext('2d')!.drawImage(video, 0, 0, kanvas.width, kanvas.height);
    onCapture(new File([kanvasKeJpeg(kanvas)], 'selfie.jpg', { type: 'image/jpeg' }));
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-4 p-6"
      style={{ background: '#000' }}
    >
      {error ? (
        <p className="text-white text-sm text-center">{error}</p>
      ) : (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={() => setReady(true)}
          className="w-full max-h-[70vh] rounded-2xl object-contain"
          style={{ transform: 'scaleX(-1)' }}
        />
      )}

      {!error && (
        <button
          onClick={jepret}
          disabled={!ready}
          className="w-full max-w-sm py-4 rounded-2xl text-sm font-bold bg-white text-black disabled:opacity-50"
        >
          {ready ? 'Ambil Selfie' : 'Membuka kamera...'}
        </button>
      )}
      <button onClick={onClose} className="text-sm font-semibold text-white underline">
        Batal
      </button>
    </div>
  );
}
