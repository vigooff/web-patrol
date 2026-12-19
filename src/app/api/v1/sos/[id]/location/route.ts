import { NextRequest, NextResponse } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { sos_reports } from '@/db/schema';
import { auth } from '@/lib/auth';
import { resolveSosLocationId } from '@/lib/utils/sos-location';

type Params = { params: Promise<{ id: string }> };

const idSchema = z.string().uuid();

const updateLocationSchema = z.object({
  latitude:  z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

/**
 * PATCH /api/v1/sos/[id]/location
 *
 * Dipakai aplikasi pegawai untuk MEMPERBARUI koordinat laporan SOS miliknya
 * sendiri ketika GPS membaik setelah laporan terkirim (flare menggeser titiknya).
 *
 * Aturan keamanan:
 * - harus login
 * - hanya pemilik laporan (user_id = session user) yang boleh mengubah
 *   -> otomatis aman lintas company, tanpa perlu filter company_id
 * - hanya selama status masih 'open' atau 'handled' (laporan 'resolved' dikunci)
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 },
      );
    }

    const { id } = await params;
    const parsedId = idSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { success: false, error: 'ID laporan tidak valid' },
        { status: 400 },
      );
    }

    const body   = await req.json().catch(() => null);
    const parsed = updateLocationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten() },
        { status: 400 },
      );
    }

        const { latitude, longitude } = parsed.data;

    const location_id = await resolveSosLocationId({
      companyId: session.user.company_id,
      latitude,
      longitude,
    });

    const [updated] = await db
      .update(sos_reports)
      .set({
        latitude:  String(latitude),
        longitude: String(longitude),
        location_id,
      })
      .where(
        and(
          eq(sos_reports.id, parsedId.data),
          eq(sos_reports.user_id, session.user.id),
          inArray(sos_reports.status, ['open', 'handled']),
        ),
      )
      .returning({
        id:        sos_reports.id,
        status:    sos_reports.status,
        latitude:  sos_reports.latitude,
        longitude: sos_reports.longitude,
      });

    if (!updated) {
      return NextResponse.json(
        { success: false, error: 'Laporan tidak ditemukan atau sudah diselesaikan' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        sos_id:    updated.id,
        status:    updated.status,
        latitude:  updated.latitude,
        longitude: updated.longitude,
      },
    });

  } catch (error) {
    console.error('[sos/location] error:', error);
    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan server' },
      { status: 500 },
    );
  }
}