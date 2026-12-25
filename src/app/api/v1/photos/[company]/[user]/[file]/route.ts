import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireRole } from '@/lib/utils/auth-guard';
import { loadPhoto } from '@/lib/storage/photos';
import { PHOTO_FILE_RE, UUID_RE } from '@/lib/storage/photo-path';

const TIPE = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

const tidakAda = () =>
  NextResponse.json({ success: false, error: 'Foto tidak ditemukan' }, { status: 404 });

// GET — hanya pemilik foto dan admin perusahaan yang sama
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ company: string; user: string; file: string }> },
) {
  const { session, error } = await requireAuth(req);
  if (error) return error;

  const { company, user, file } = await params;
  if (!UUID_RE.test(company) || !UUID_RE.test(user) || !PHOTO_FILE_RE.test(file)) return tidakAda();
  if (company !== session!.user.company_id) return tidakAda();

  if (user !== session!.user.id) {
    const { allowed } = await requireRole(session!.user.role_id, ['superadmin', 'admin']);
    if (!allowed) return tidakAda();
  }

  const data = await loadPhoto(`${company}/${user}/${file}`);
  if (!data) return tidakAda();

  return new NextResponse(data, {
    headers: {
      'Content-Type': TIPE[file.split('.').pop() as keyof typeof TIPE],
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
