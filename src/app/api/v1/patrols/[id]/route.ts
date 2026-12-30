
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  patrols,
  patrol_logs,
  patrol_tracks,
  patrol_checkpoints,
  users,
} from '@/db/schema';
import { requireAuth, requireRole } from '@/lib/utils/auth-guard';
import { eq, and } from 'drizzle-orm';

type Params = { params: Promise<{ id: string }> };

// GET — detail satu sesi patroli, lengkap dengan log checkpoint + GPS track
export async function GET(req: NextRequest, { params }: Params) {
  const { session, error } = await requireAuth(req);
  if (error) return error;

  const { id } = await params;

  try {
    // Pastikan patroli berasal dari perusahaan user yang sedang login.
    const [result] = await db
      .select({ patrol: patrols })
      .from(patrols)
      .innerJoin(users, eq(patrols.user_id, users.id))
      .where(
        and(
          eq(patrols.id, id),
          eq(users.company_id, session!.user.company_id),
        ),
      )
      .limit(1);

    const patrol = result?.patrol;

    if (!patrol) {
      return NextResponse.json(
        { success: false, error: 'Sesi patroli tidak ditemukan' },
        { status: 404 },
      );
    }
    // Employee hanya boleh melihat patroli miliknya sendiri.
    // Superadmin boleh melihat patroli dalam perusahaan yang sama.
    if (patrol.user_id !== session!.user.id) {
      const { allowed } = await requireRole(
        session!.user.role_id,
        ['superadmin'],
      );

      if (!allowed) {
        return NextResponse.json(
          { success: false, error: 'Akses ditolak' },
          { status: 403 },
        );
      }
    }

    const [logs, tracks] = await Promise.all([
      db
        .select({
          id: patrol_logs.id,
          checkpoint_id: patrol_logs.checkpoint_id,
          checkpoint_name: patrol_checkpoints.name,
          scanned_at: patrol_logs.scanned_at,
          latitude: patrol_logs.latitude,
          longitude: patrol_logs.longitude,
          photo_url: patrol_logs.photo_url,
          is_valid: patrol_logs.is_valid,
        })
        .from(patrol_logs)
        .innerJoin(
          patrol_checkpoints,
          eq(patrol_logs.checkpoint_id, patrol_checkpoints.id),
        )
        .where(eq(patrol_logs.patrol_id, id)),

      db
        .select()
        .from(patrol_tracks)
        .where(eq(patrol_tracks.patrol_id, id))
        .orderBy(patrol_tracks.recorded_at),
    ]);

    return NextResponse.json({
      success: true,
      data: {
        ...patrol,
        logs,
        tracks,
      },
    });
  } catch (err) {
    console.error('[patrols/:id] GET error:', err);
    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan server' },
      { status: 500 },
    );
  }
}
