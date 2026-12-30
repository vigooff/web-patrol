
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { sos_reports, users } from '@/db/schema';
import { requireAuthWithRole } from '@/lib/utils/auth-guard';
import { eq, and } from 'drizzle-orm';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  const { session, error } = await requireAuthWithRole(req, ['superadmin']);
  if (error) return error;

  const { id } = await params;
  const companyId = session!.user.company_id;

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

  if (report.status !== 'open') {
    return NextResponse.json(
      { success: false, error: 'Hanya laporan berstatus open yang dapat ditangani' },
      { status: 409 },
    );
  }

  const [updated] = await db
    .update(sos_reports)
    .set({
      status: 'handled',
      handled_by: session!.user.id,
      handled_at: new Date(),
    })
    .where(
      and(
        eq(sos_reports.id, id),
        eq(sos_reports.user_id, report.user_id),
        eq(sos_reports.status, 'open'),
      ),
    )
    .returning();

  if (!updated) {
    return NextResponse.json(
      { success: false, error: 'Laporan sudah berubah atau telah ditangani' },
      { status: 409 },
    );
  }

  return NextResponse.json({ success: true, data: updated });
}
