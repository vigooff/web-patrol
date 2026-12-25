import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { getStore } from '@netlify/blobs';

// Di Netlify set PHOTO_STORAGE=netlify. Di laptop foto masuk .data/photos (di luar public/).
const pakaiBlobs = () => process.env.PHOTO_STORAGE === 'netlify';
const store = () => getStore({ name: 'photos', consistency: 'strong' });
const lokal = (key: string) => join(process.cwd(), '.data', 'photos', ...key.split('/'));

export async function savePhoto(key: string, data: Buffer) {
  if (pakaiBlobs()) {
    await store().set(key, new Uint8Array(data).buffer);
    return;
  }
  await mkdir(dirname(lokal(key)), { recursive: true });
  await writeFile(lokal(key), data);
}

export async function loadPhoto(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (pakaiBlobs()) {
    const data = await store().get(key, { type: 'arrayBuffer' });
    return data ? new Uint8Array(data) : null;
  }
  try {
    return new Uint8Array(await readFile(lokal(key)));
  } catch {
    return null;
  }
}
