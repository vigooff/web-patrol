const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export const UUID_RE = new RegExp(`^${UUID}$`);
export const PHOTO_FILE_RE = new RegExp(`^${UUID}\\.(jpg|png|webp)$`);
export const PHOTO_URL_RE = new RegExp(`^/api/v1/photos/${UUID}/${UUID}/${UUID}\\.(jpg|png|webp)$`);

// Foto yang dikirim klien harus berada di folder miliknya sendiri
export function isOwnPhoto(url: string, companyId: string, userId: string) {
  return PHOTO_URL_RE.test(url) && url.startsWith(`/api/v1/photos/${companyId}/${userId}/`);
}

export function detectImage(b: Uint8Array): 'jpg' | 'png' | 'webp' | null {
  const ascii = (a: number, z: number) => String.fromCharCode(...b.subarray(a, z));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}
