
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import {
  patrols,
  patrol_logs,
  patrol_checkpoints,
} from '@/db/schema';
import { requireAuth } from '@/lib/utils/auth-guard';
import { eq, and } from 'drizzle-orm';

type Params = { params: Promise<{ id: string }> };

// POST — mengakhiri sesi patroli dan menghitung hasil checkpoint
export async function POST(req: NextRequest, { params }: Params) {
  const { session, error } = await requireAuth(req);
  if (error) return error;

  const { id: patrolId } = await params;

  try {
    // Pastikan sesi patroli milik employee yang login.
    const [patrol] = await db
      .select()
      .from(patrols)
      .where(
        and(
          eq(patrols.id, patrolId),
          eq(patrols.user_id, session!.user.id),
        ),
      )
      .limit(1);

    if (!patrol) {
      return NextResponse.json(
        { success: false, error: 'Sesi patroli tidak ditemukan' },
        { status: 404 },
      );
    }

    if (patrol.status !== 'ongoing') {
      return NextResponse.json(
        { success: false, error: 'Sesi patroli sudah selesai' },
        { status: 422 },
      );
    }

    // Ambil seluruh checkpoint pada lokasi patroli.
    const checkpoints = await db
      .select({ id: patrol_checkpoints.id })
      .from(patrol_checkpoints)
      .where(eq(patrol_checkpoints.location_id, patrol.location_id));

    // Ambil seluruh hasil scan pada sesi ini.
    const logs = await db
      .select({
        checkpoint_id: patrol_logs.checkpoint_id,
        is_valid: patrol_logs.is_valid,
      })
      .from(patrol_logs)
      .where(eq(patrol_logs.patrol_id, patrolId));

    const totalCheckpoints = checkpoints.length;

    const validScans = logs.filter((log) => log.is_valid === true);
    const invalidScans = logs.filter((log) => log.is_valid === false);

    const scannedCheckpointIds = new Set(
      validScans.map((log) => log.checkpoint_id),
    );

    const reasons: string[] = [];

    if (totalCheckpoints === 0) {
      reasons.push('no_checkpoint');
    } else if (logs.length === 0) {
      reasons.push('no_scan');
    }

    if (
      totalCheckpoints > 0 &&
      scannedCheckpointIds.size < totalCheckpoints
    ) {
      reasons.push('incomplete');
    }

    if (invalidScans.length > 0) {
      reasons.push('invalid_scan');
    }

    const needsReview = reasons.length > 0;

    // Simpan hasil akhir patroli.
    const [updated] = await db
      .update(patrols)
      .set({
        status: 'completed',
        review_status: needsReview ? 'pending' : 'none',
        review_reasons: reasons,
      })
      .where(
        and(
          eq(patrols.id, patrolId),
          eq(patrols.user_id, session!.user.id),
          eq(patrols.status, 'ongoing'),
        ),
      )
      .returning();

    if (!updated) {
      return NextResponse.json(
        { success: false, error: 'Sesi patroli gagal diselesaikan' },
        { status: 422 },
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        patrol_id: updated.id,
        status: updated.status,
        checkpoints_total: totalCheckpoints,
        checkpoints_scanned: validScans.length,
        checkpoints_invalid: invalidScans.length,
        completion_rate:
          totalCheckpoints > 0
            ? Math.round(
              (scannedCheckpointIds.size / totalCheckpoints) * 100,
            )
            : 0,
        needs_review: needsReview,
        review_status: updated.review_status,
        review_reasons: reasons,
      },
    });
  } catch (err) {
    console.error('[patrols/:id/end] POST error:', err);

    return NextResponse.json(
      { success: false, error: 'Terjadi kesalahan server' },
      { status: 500 },
    );
  }
}
