import { Camera } from '@capacitor/camera';
import { isNativePlatform } from '@/lib/utils/platform';

export const PESAN_IZIN_KAMERA =
  'Izin kamera ditolak. Aktifkan di Setelan → Aplikasi → pilih app ini → Izin → Kamera, lalu coba lagi.';

// false hanya kalau izin benar-benar ditolak di app Android
export async function ensureCameraPermission(): Promise<boolean> {
  if (!isNativePlatform()) return true;
  try {
    let status = await Camera.checkPermissions();
    if (status.camera !== 'granted') {
      status = await Camera.requestPermissions({ permissions: ['camera'] });
    }
    return status.camera === 'granted';
  } catch {
    return true; // plugin tidak tersedia: biarkan WebView yang meminta izin
  }
}
