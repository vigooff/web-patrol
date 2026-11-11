'use client';

import { useEffect } from 'react';
import { resumePendingSos } from '@/lib/sos-outbox';

/**
 * Tidak menampilkan apa pun. Dipasang di layout pegawai supaya laporan SOS
 * yang tertunda (misal aplikasi sempat ditutup saat GPS belum siap) dilanjutkan
 * begitu halaman pegawai apa pun dibuka, bukan hanya halaman SOS.
 */
export default function SosOutboxResumer() {
  useEffect(() => {
    resumePendingSos();
  }, []);

  return null;
}