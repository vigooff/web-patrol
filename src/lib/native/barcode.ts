import { Capacitor } from '@capacitor/core';
import { isNativePlatform } from '../utils/platform';

/**
 * Barcode bridge — LAPIS 1 pemindai QR: ML Kit native (Google Code Scanner).
 *
 * Analogi RPG: ini "kompas jadi" milik Google. Kalau kompasnya tidak ada atau
 * rusak, pemanggil (QrScanButton) otomatis pindah ke lapis 2 (pemindai
 * JavaScript di WebView), lalu lapis 3 (input manual).
 *
 * Hasilnya sengaja berupa objek terstruktur, bukan throw, supaya pemanggil
 * bisa membedakan:
 *  - ok          : kode terbaca
 *  - cancelled   : pegawai menutup pemindai sendiri -> JANGAN pindah lapis
 *  - unavailable : lapis ini tidak bisa dipakai -> pindah ke lapis 2
 *
 * Catatan: scan() versi Google Code Scanner tidak butuh izin kamera, tetapi
 * butuh Google Play Services. Di Android, modul pemindai Google kadang belum
 * terunduh (misal APK dipasang lewat adb). Bila belum ada, kita minta
 * pengunduhan di latar belakang untuk pemakaian berikutnya dan untuk kali ini
 * pindah ke lapis 2.
 */

export type NativeScanResult =
  | { status: 'ok'; value: string }
  | { status: 'cancelled' }
  | { status: 'unavailable'; reason: string };

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export async function scanQrNative(): Promise<NativeScanResult> {
  if (!isNativePlatform()) {
    return { status: 'unavailable', reason: 'Bukan aplikasi native.' };
  }

  try {
    // Dimuat saat dibutuhkan saja, supaya build web biasa tidak ikut memuat plugin ini.
    const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');

    const { supported } = await BarcodeScanner.isSupported();
    if (!supported) {
      return { status: 'unavailable', reason: 'Perangkat tidak mendukung pemindai ML Kit.' };
    }

    if (Capacitor.getPlatform() === 'android') {
      const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
      if (!available) {
        // Unduh di latar belakang untuk pemakaian berikutnya; kali ini pakai lapis 2.
        void BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => undefined);
        return {
          status: 'unavailable',
          reason: 'Modul pemindai Google belum terpasang (sedang diunduh).',
        };
      }
    }

    const { barcodes } = await BarcodeScanner.scan({
      formats: [BarcodeFormat.QrCode],
      autoZoom: true,
    });

    const first = barcodes[0];
    const value = (first?.rawValue ?? first?.displayValue ?? '').trim();
    if (!value) return { status: 'cancelled' };

    return { status: 'ok', value };
  } catch (err) {
    const message = errorMessage(err);
    // Pegawai menutup pemindai sendiri: bukan kegagalan.
    if (message.toLowerCase().includes('cancel')) return { status: 'cancelled' };
    return { status: 'unavailable', reason: message };
  }
}
