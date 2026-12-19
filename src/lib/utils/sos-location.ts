import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { locations } from '@/db/schema';
import { haversineDistance } from '@/lib/utils/geo';

/**
 * Zona label SOS = radius lokasi × faktor ini.
 * Analogi RPG: tembok benteng (radius) + parit penyangga (margin).
 * Parit menyerap GPS yang melenceng di dalam gedung.
 */
export const SOS_RADIUS_FACTOR = 2;
const DEFAULT_RADIUS_M = 100;

/**
 * Cari lokasi aktif milik company yang pusatnya terdekat dari koordinat SOS,
 * selama jaraknya masih di dalam zona (radius × SOS_RADIUS_FACTOR).
 * Di luar semua zona -> null (jujur, koordinat SOS tetap tersimpan utuh).
 * Seri jarak -> id terkecil (stabil).
 *
 * Tidak pernah melempar error: gagal cari lokasi tidak boleh menghalangi SOS.
 */
export async function resolveSosLocationId(params: {
  companyId: string;
  latitude: number;
  longitude: number;
}): Promise<string | null> {
  const { companyId, latitude, longitude } = params;

  try {
    const rows = await db
      .select({
        id:            locations.id,
        latitude:      locations.latitude,
        longitude:     locations.longitude,
        radius_meters: locations.radius_meters,
      })
      .from(locations)
      .where(and(eq(locations.company_id, companyId), eq(locations.is_active, true)));

    let best: { id: string; distance: number } | null = null;

    for (const loc of rows) {
      const distance = haversineDistance(
        latitude,
        longitude,
        Number(loc.latitude),
        Number(loc.longitude),
      );
      const zone = (loc.radius_meters ?? DEFAULT_RADIUS_M) * SOS_RADIUS_FACTOR;
      if (distance > zone) continue;

      if (
        !best ||
        distance < best.distance ||
        (distance === best.distance && loc.id < best.id)
      ) {
        best = { id: loc.id, distance };
      }
    }

    return best?.id ?? null;
  } catch (error) {
    console.error('[sos-location] gagal menurunkan location_id:', error);
    return null;
  }
}