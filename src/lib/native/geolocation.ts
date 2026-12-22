import { registerPlugin } from '@capacitor/core';
import { Geolocation, type PermissionStatus } from '@capacitor/geolocation';
import { isNativePlatform } from '../utils/platform';

/**
 * Geolocation bridge — "adapter" biar semua halaman yang butuh GPS
 * (check-in, patroli, SOS) nggak perlu tahu apakah lagi jalan di
 * native app atau browser biasa. Signature sengaja dibuat mirip
 * `navigator.geolocation` biar migrasi dari kode lama minim perubahan.
 *
 * Deteksi lokasi palsu: pakai getVerifiedPosition() (plugin SecureLocation).
 */

export interface BridgePosition {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number;
  };
  timestamp: number;
  isMockLocation?: boolean; // hanya terisi dari getVerifiedPosition() di Android
}

export interface BridgePositionOptions {
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
}

function toBridgePosition(pos: {
  coords: { latitude: number; longitude: number; accuracy: number };
  timestamp: number;
}): BridgePosition {
  return {
    coords: {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
    },
    timestamp: pos.timestamp,
    isMockLocation: undefined,
  };
}

const SecureLocation = registerPlugin<{
  enableLocation(): Promise<void>;
  getPosition(): Promise<{
    latitude: number;
    longitude: number;
    accuracy: number;
    timestamp: number;
    isMock: boolean;
  }>;
}>('SecureLocation');

/**
 * Posisi baru untuk bukti kehadiran. Di Android, tanda lokasi palsu menempel
 * pada posisi yang sama. Kalau plugin gagal (mis. APK lama), sengaja error,
 * tidak diam-diam balik ke GPS biasa. Di browser tidak ada deteksi.
 */
export async function getVerifiedPosition(): Promise<BridgePosition> {
  if (!isNativePlatform()) {
    return new Promise((resolve, reject) => {
      getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  }

  // Harus paling awal: cek izin dari @capacitor/geolocation error kalau GPS HP mati
  await SecureLocation.enableLocation();
  await requestLocationPermission();
  const pos = await SecureLocation.getPosition();
  return {
    coords: { latitude: pos.latitude, longitude: pos.longitude, accuracy: pos.accuracy },
    timestamp: pos.timestamp,
    isMockLocation: pos.isMock,
  };
}

/** Minta izin lokasi secara eksplisit — dipanggil sebelum tampilkan rationale/permission dialog. */
export async function requestLocationPermission(): Promise<boolean> {
  if (!isNativePlatform()) return true; // browser urus izinnya sendiri lewat prompt native browser

  const current: PermissionStatus = await Geolocation.checkPermissions();
  if (current.location === 'granted' || current.coarseLocation === 'granted') return true;

  const requested = await Geolocation.requestPermissions();
  return requested.location === 'granted' || requested.coarseLocation === 'granted';
}

/** Setara `navigator.geolocation.getCurrentPosition` — dipakai di check-in & SOS. */
export async function getCurrentPosition(
  onSuccess: (pos: BridgePosition) => void,
  onError?: (err: unknown) => void,
  options?: BridgePositionOptions,
): Promise<void> {
  try {
    if (isNativePlatform()) {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: options?.enableHighAccuracy ?? true,
        timeout: options?.timeout ?? 10000,
        maximumAge: options?.maximumAge,
      });
      onSuccess(toBridgePosition(pos));
    } else {
      navigator.geolocation?.getCurrentPosition(
        (pos) => onSuccess(toBridgePosition(pos)),
        (err) => onError?.(err),
        options,
      );
    }
  } catch (err) {
    onError?.(err);
  }
}

/**
 * Setara `navigator.geolocation.watchPosition` — dipakai di halaman patroli.
 * Return watchId (string di native, number di web) — treat sebagai opaque
 * value, cukup dipassing balik ke `clearWatch`.
 */
export async function watchPosition(
  onSuccess: (pos: BridgePosition) => void,
  onError?: (err: unknown) => void,
  options?: BridgePositionOptions,
): Promise<string | number | null> {
  if (isNativePlatform()) {
    try {
      const watchId = await Geolocation.watchPosition(
        {
          enableHighAccuracy: options?.enableHighAccuracy ?? true,
          timeout: options?.timeout ?? 10000,
        },
        (pos, err) => {
          if (err || !pos) {
            onError?.(err);
            return;
          }
          onSuccess(toBridgePosition(pos));
        },
      );
      return watchId;
    } catch (err) {
      onError?.(err);
      return null;
    }
  }

  const id = navigator.geolocation?.watchPosition(
    (pos) => onSuccess(toBridgePosition(pos)),
    (err) => onError?.(err),
    options,
  );
  return id ?? null;
}

/** Setara `navigator.geolocation.clearWatch`. */
export async function clearWatch(watchId: string | number | null): Promise<void> {
  if (watchId === null) return;

  if (isNativePlatform()) {
    try {
      await Geolocation.clearWatch({ id: String(watchId) });
    } catch {
      // Watcher sudah tidak ada (mis. dihentikan plugin setelah error): tidak ada yang perlu dibersihkan
    }
  } else if (typeof watchId === 'number') {
    navigator.geolocation?.clearWatch(watchId);
  }
}
