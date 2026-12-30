
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { locations, patrol_checkpoints } from '@/db/schema';
import { requireAuth, requireRole } from '@/lib/utils/auth-guard';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

type Params = {
  params: Promise<{
    id: string;
    checkpointId: string;
  }>;
};

const updateCheckpointSchema = z.object({
  name: z.string().min(2).max(255).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  order_index: z.number().int().min(0).optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: 'Minimal satu field harus diubah',
});

async function authorizeCheckpoint(
  req: NextRequest,
  locationId: string,
  checkpointId: string,
) {
  const { session, error } = await requireAuth(req);
  if (error) return { error };

  const { allowed } = await requireRole(
    session!.user.role_id,
    ['superadmin'],
  );

  if (!allowed) {
    return {
      error: NextResponse.json(
        { success: false, error: 'Hanya Superadmin yang dapat mengelola checkpoint' },
        { status: 403 },
      ),
    };
  }

  const [checkpoint] = await db
    .select({ id: patrol_checkpoints.id })
    .from(patrol_checkpoints)
    .innerJoin(
      locations,
      eq(patrol_checkpoints.location_id, locations.id),
    )
    .where(
      and(
        eq(patrol_checkpoints.id, checkpointId),
        eq(patrol_checkpoints.location_id, locationId),
        eq(locations.company_id, session!.user.company_id),
      ),
    )
    .limit(1);

  if (!checkpoint) {
    return {
      error: NextResponse.json(
        { success: false, error: 'Checkpoint tidak ditemukan' },
        { status: 404 },
      ),
    };
  }

  return { error: null };
}

// PATCH - edit checkpoint
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id, checkpointId } = await params;

  try {
    const auth = await authorizeCheckpoint(req, id, checkpointId);
    if (auth.error) return auth.error;

    const body = await req.json();
    const parsed = updateCheckpointSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const data = parsed.data;

    const [updated] = await db
      .update(patrol_checkpoints)
      .set({
        ...(data.name !== undefined && { name: data.name }),
        ...(data.latitude !== undefined && {
          latitude: String(data.latitude),
        }),
        ...(data.longitude !== undefined && {
          longitude: String(data.longitude),
        }),
        ...(data.order_index !== undefined && {
          order_index: data.order_index,
        }),
      })
      .where(
        and(
          eq(patrol_checkpoints.id, checkpointId),
          eq(patrol_checkpoints.location_id, id),
        ),
      )
      .returning();

    return NextResponse.json({ success: true, data: updated });
  } catch (err) {
    console.error('[checkpoints] PATCH error:', err);
    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan server' },
      { status: 500 },
    );
  }
}

// DELETE - hapus checkpoint
export async function DELETE(req: NextRequest, { params }: Params) {
  const { id, checkpointId } = await params;

  try {
    const auth = await authorizeCheckpoint(req, id, checkpointId);
    if (auth.error) return auth.error;

    const [deleted] = await db
      .delete(patrol_checkpoints)
      .where(
        and(
          eq(patrol_checkpoints.id, checkpointId),
          eq(patrol_checkpoints.location_id, id),
        ),
      )
      .returning({ id: patrol_checkpoints.id });

    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'Checkpoint tidak ditemukan' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Checkpoint berhasil dihapus',
    });
  } catch (err) {
    console.error('[checkpoints] DELETE error:', err);
    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan server' },
      { status: 500 },
    );
  }
}
