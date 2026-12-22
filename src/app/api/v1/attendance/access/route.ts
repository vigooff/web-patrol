import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { users } from '@/db/schema';
import { requireAuth } from '@/lib/utils/auth-guard';

// GET: apakah akun ini boleh absen lewat browser (dibaca langsung dari DB)
export async function GET(req: NextRequest) {
  const { session, error } = await requireAuth(req);
  if (error) return error;

  const [u] = await db
    .select({ allowed: users.allow_web_attendance })
    .from(users)
    .where(eq(users.id, session!.user.id))
    .limit(1);

  return NextResponse.json({ success: true, data: { web_allowed: !!u?.allowed } });
}
