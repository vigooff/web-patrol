import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { users } from '@/db/schema';

/**
 * Absen dari browser hanya untuk karyawan yang diizinkan admin.
 * Klaim source dikirim klien, jadi ini penghalang, bukan jaminan penuh.
 * Return null kalau boleh lanjut, atau response 403 kalau ditolak.
 */
export async function rejectWebIfNotAllowed(
  userId: string,
  device_info?: { source?: 'app' | 'web' },
  activity: 'Absen' | 'Patroli' = 'Absen',
) {
  if (device_info?.source === 'app') return null;

  const [u] = await db
    .select({ allowed: users.allow_web_attendance })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (u?.allowed) return null;

  return NextResponse.json(
    {
      success: false,
      error:
        `${activity} lewat browser tidak diizinkan untuk akun Anda. Gunakan aplikasi Android, atau minta admin mengaktifkan izin via browser.`,
    },
    { status: 403 },
  );
}
