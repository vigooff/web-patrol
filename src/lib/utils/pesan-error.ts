const LABEL: Record<string, string> = {
  name: 'Nama', code: 'Kode', address: 'Alamat',
  latitude: 'Latitude', longitude: 'Longitude', radius_meters: 'Radius',
};

// API mengirim error berupa teks, atau objek validasi Zod. Halaman hanya bisa menampilkan teks.
export function pesanError(error: unknown, cadangan: string): string {
  if (typeof error === 'string') return error;
  const kolom = Object.keys((error as { fieldErrors?: object } | null)?.fieldErrors ?? {});
  return kolom.length ? `Periksa lagi isian: ${kolom.map((k) => LABEL[k] ?? k).join(', ')}` : cadangan;
}
