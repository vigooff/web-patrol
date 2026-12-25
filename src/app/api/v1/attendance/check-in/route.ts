import { isOwnPhoto } from '@/lib/storage/photo-path';
import { loadPhoto } from '@/lib/storage/photos';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { attendances, locations } from '@/db/schema';
import { checkInSchema } from '@/lib/validations';
import { validateGeofence } from '@/lib/utils/geo';
import { todayWIB } from '@/lib/utils/date';
import { auth } from '@/lib/auth';
import { rejectWebIfNotAllowed } from '@/lib/utils/web-attendance';
import { openSince } from '@/lib/utils/attendance';
import { and, eq, gte, isNull } from 'drizzle-orm';

export async function POST(req: NextRequest) {
  try {
    // 1. Cek autentikasi
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    // 2. Validasi body
    const body   = await req.json();
    const parsed = checkInSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const { location_id, latitude, longitude, photo_url, device_info } = parsed.data;
    const today = todayWIB();

    const webDenied = await rejectWebIfNotAllowed(session.user.id, device_info);
    if (webDenied) return webDenied;

    // Bukti kehadiran: lokasi palsu ditolak, bukan sekadar ditandai
    if (device_info?.is_mock_location) {
      return NextResponse.json(
        { success: false, error: 'Lokasi palsu terdeteksi. Matikan aplikasi fake GPS, lalu coba lagi.' },
        { status: 422 },
      );
    }

    // Shift sebelumnya (bisa bertanggal kemarin) harus ditutup dulu
    const [open] = await db
      .select({ id: attendances.id })
      .from(attendances)
      .where(
        and(
          eq(attendances.user_id, session.user.id),
          isNull(attendances.check_out_time),
          gte(attendances.check_in_time, openSince()),
        ),
      )
      .limit(1);

    if (open) {
      return NextResponse.json(
        { success: false, error: 'Shift sebelumnya belum check-out' },
        { status: 409 },
      );
    }

    // 3. Tolak kalau hari ini sudah ada absensi (lokasi apa pun)
    const [already] = await db
      .select({ id: attendances.id })
      .from(attendances)
      .where(and(eq(attendances.user_id, session.user.id), eq(attendances.date, today)))
      .limit(1);

    if (already) {
      return NextResponse.json(
        { success: false, error: 'Anda sudah check-in hari ini' },
        { status: 409 },
      );
    }

    // 4. Ambil lokasi: wajib milik company user & aktif (multi-tenant)
    const [location] = await db
      .select()
      .from(locations)
      .where(
        and(
          eq(locations.id, location_id),
          eq(locations.company_id, session.user.company_id),
          eq(locations.is_active, true),
        ),
      )
      .limit(1);

    if (!location) {
      return NextResponse.json(
        { success: false, error: 'Lokasi tidak ditemukan' },
        { status: 404 },
      );
    }

    const radius = location.radius_meters ?? 100;

    // 5. Validasi geofence + deteksi fake GPS
    const geoCheck = validateGeofence({
      userLat:        latitude,
      userLng:        longitude,
      locationLat:    Number(location.latitude),
      locationLng:    Number(location.longitude),
      radiusMeters:   radius,
      accuracyMeters: device_info?.accuracy_meters,
      isMockLocation: device_info?.is_mock_location,
    });

    // 6. Tolak jika di luar radius
    if (!geoCheck.isWithinRadius) {
      return NextResponse.json(
        {
          success: false,
          error: `Anda berada ${geoCheck.distanceMeters}m dari lokasi. Radius maksimal ${radius}m`,
          data: { distance_from_location: geoCheck.distanceMeters },
        },
        { status: 422 },
      );
    }

    // 7. Hanya terima foto yang ada di folder pegawai ini
    if (
      !photo_url ||
      !isOwnPhoto(photo_url, session!.user.company_id, session!.user.id) ||
      !(await loadPhoto(photo_url.replace('/api/v1/photos/', '')))
    ) {
      return NextResponse.json(
        { success: false, error: 'Selfie wajib diambil sebelum check-in' },
        { status: 400 },
      );
    }
    const photoUrl = photo_url;

    // 8. Simpan attendance, tetap simpan meski mencurigakan, tapi flag is_fake_gps
    const [attendance] = await db
      .insert(attendances)
      .values({
        user_id:        session.user.id,
        location_id,
        date:           today,
        status:         'present',
        check_in_time:  new Date(),
        check_in_lat:   String(latitude),
        check_in_lng:   String(longitude),
        check_in_photo: photoUrl,
        is_fake_gps:    geoCheck.isSuspicious,
      })
      .returning();

    return NextResponse.json({
      success: true,
      data: {
        attendance_id:           attendance.id,
        status:                  attendance.status,
        is_within_radius:        geoCheck.isWithinRadius,
        distance_from_location:  geoCheck.distanceMeters,
        check_in_time:           attendance.check_in_time,
        warning: geoCheck.isSuspicious
          ? `Terdeteksi kemungkinan kecurangan: ${geoCheck.suspicionReasons.join(', ')}`
          : null,
      },
    });

  } catch (error: any) {
    // Double-tap / race: unique index (user, date, lokasi). Drizzle baru bisa membungkus error di .cause
    if (error?.code === '23505' || error?.cause?.code === '23505') {
      return NextResponse.json(
        { success: false, error: 'Anda sudah check-in hari ini' },
        { status: 409 },
      );
    }
    console.error('[check-in] error:', error);
    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan server' },
      { status: 500 },
    );
  }
}