// Batas absen terbuka (sudah check-in, belum check-out) masih dianggap sah
export const MAX_OPEN_HOURS = 16;

export function openSince(): Date {
  return new Date(Date.now() - MAX_OPEN_HOURS * 60 * 60 * 1000);
}

/** Lupa check-out: lewat batas. Dipakai server dan tampilan, tanpa kolom baru di DB. */
export function isForgottenCheckOut(a: {
  check_in_time: Date | string | null;
  check_out_time: Date | string | null;
}): boolean {
  if (!a.check_in_time || a.check_out_time) return false;
  return new Date(a.check_in_time) < openSince();
}

/** Apakah waktu tersebut masih dalam N hari terakhir. */
export function isWithinDays(t: Date | string | null, days: number): boolean {
  if (!t) return false;
  return Date.now() - new Date(t).getTime() < days * 24 * 60 * 60 * 1000;
}
