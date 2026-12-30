
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { sos_reports, users } from '@/db/schema';
import { requireAuthWithRole } from '@/lib/utils/auth-guard';
import { eq, and, ne } from 'drizzle-orm';
import { z } from 'zod';

type Params = { params: Promise<{ id: string }> };

const resolveSchema = z.object({
  resolution: z.string().max(2000).optional(),
});

export async function PATCH(req: NextRequest, { params }: Params) {
  const { session, error } = await requireAuthWithRole(req, ['superadmin']);
  if (error) return error;

  const { id } = await params;
  const companyId = session!.user.company_id;

  const body = await req.json().catch(() => ({}));
  const parsed = resolveSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { success: false, error: 'Format penyelesaian tidak valid' },
      { status: 400 },
    );
  }

  const [report] = await db
    .select({
      id: sos_reports.id,
      user_id: sos_reports.user_id,
      status: sos_reports.status,
    })
    .from(sos_reports)
    .innerJoin(users, eq(sos_reports.user_id, users.id))
    .where(
      and(
        eq(sos_reports.id, id),
        eq(users.company_id, companyId),
      ),
    )
    .limit(1);

  if (!report) {
    return NextResponse.json(
      { success: false, error: 'Laporan tidak ditemukan' },
      { status: 404 },
    );
  }

  if (report.status === 'resolved') {
    return NextResponse.json(
      { success: false, error: 'Laporan sudah diselesaikan' },
      { status: 409 },
    );
  }

  const [updated] = await db
    .update(sos_reports)
    .set({
      status: 'resolved',
      resolution: parsed.data.resolution ?? 'Diselesaikan oleh admin',
      handled_by: session!.user.id,
      handled_at: new Date(),
    })
    .where(
      and(
        eq(sos_reports.id, id),
        eq(sos_reports.user_id, report.user_id),
        ne(sos_reports.status, 'resolved'),
      ),
    )
    .returning();

  if (!updated) {
    return NextResponse.json(
      { success: false, error: 'Laporan sudah berubah atau telah diselesaikan' },
      { status: 409 },
    );
  }

  return NextResponse.json({ success: true, data: updated });
}
