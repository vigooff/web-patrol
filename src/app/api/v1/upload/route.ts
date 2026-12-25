import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { requireAuth } from '@/lib/utils/auth-guard';
import { savePhoto } from '@/lib/storage/photos';
import { detectImage } from '@/lib/storage/photo-path';

const MAKS = 4 * 1024 * 1024;

const gagal = (error: string, status: number) =>
  NextResponse.json({ success: false, error }, { status });

// POST — upload foto (multipart). Disimpan privat per perusahaan dan pegawai.
export async function POST(req: NextRequest) {
  const { session, error } = await requireAuth(req);
  if (error) return error;

  try {
    const file = (await req.formData()).get('file');
    if (!(file instanceof File)) return gagal('File wajib disertakan', 400);
    if (file.size > MAKS) return gagal('Ukuran file maksimal 4MB', 413);

    const buffer = Buffer.from(await file.arrayBuffer());
    const ext = detectImage(buffer);
    if (!ext) return gagal('File harus berupa foto JPG, PNG, atau WEBP', 415);

    const key = `${session!.user.company_id}/${session!.user.id}/${randomUUID()}.${ext}`;
    await savePhoto(key, buffer);

    return NextResponse.json({ success: true, data: { url: `/api/v1/photos/${key}` } }, { status: 201 });
  } catch (err) {
    console.error('[upload] error:', err);
    return gagal('Gagal menyimpan foto', 500);
  }
}
