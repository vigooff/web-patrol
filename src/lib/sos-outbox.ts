/**
 * SOS outbox — "kotak keluar" laporan darurat.
 *
 * Analogi RPG: flare dilempar dulu begitu ada titik posisi (sekasar apa pun),
 * lalu flare itu menggeser titiknya sendiri saat kompas makin presisi.
 * Kalau belum ada titik sama sekali, flare disimpan di inventory dan
 * dilempar otomatis begitu titik pertama didapat.
 *
 * Aturan:
 * 1. Ada titik GPS (akurasi berapa pun)  -> laporan langsung dikirim.
 * 2. Belum ada titik sama sekali         -> laporan disimpan (pending),
 *                                           terkirim otomatis saat titik didapat.
 * 3. Setelah terkirim, GPS tetap dipantau. Tiap kali ada titik yang jauh lebih
 *    akurat, koordinat laporan diperbarui (PATCH). Berhenti saat akurasi
 *    <= GOOD_ACCURACY_M atau setelah REFINE_WINDOW_MS.
 * 4. Gagal karena jaringan / server (5xx)  -> dicoba lagi tiap RETRY_MS.
 *
 * Modul ini hidup di luar komponen React, jadi tetap jalan saat pegawai
 * pindah tab (navigasi di dalam aplikasi). Pending disimpan di localStorage
 * dan dilanjutkan oleh resumePendingSos() saat halaman SOS dibuka lagi.
 *
 * Keterbatasan: hanya jalan selama aplikasi terbuka. Kirim di latar belakang
 * butuh pekerjaan native terpisah (ada di backlog).
 */

import {
  watchPosition,
  clearWatch,
  getCurrentPosition,
  type BridgePosition,
} from '@/lib/native/geolocation';

// ─────────────────────────────────────────
// TIPE
// ─────────────────────────────────────────

export type SosCategory = 'FIRE' | 'ACCIDENT' | 'CRIME' | 'MEDICAL';

export type SosPhase =
  | 'idle'         // belum ada laporan
  | 'waiting_gps'  // tersimpan, menunggu titik GPS pertama
  | 'sending'      // sedang mengirim
  | 'retrying'     // gagal (jaringan/server), akan dicoba lagi
  | 'sent'         // terkirim, lokasi masih disempurnakan
  | 'done'         // terkirim dan lokasi final
  | 'failed';      // ditolak server (bukan masalah jaringan)

export interface SosOutboxState {
  phase: SosPhase;
  message: string;
  accuracy: number | null; // akurasi titik terbaik yang sudah terkirim (meter)
}

interface PendingJob {
  category: SosCategory;
  description?: string;
  createdAt: number;
  sosId: string | null;
  bestAccuracy: number | null;
  refineUntil: number | null;
}

interface ApiResult {
  success?: boolean;
  error?: unknown;
  data?: { sos_id?: string };
}

// ─────────────────────────────────────────
// KONSTANTA
// ─────────────────────────────────────────

const STORAGE_KEY = 'sos_outbox_v1';
const CATEGORIES: readonly string[] = ['FIRE', 'ACCIDENT', 'CRIME', 'MEDICAL'];

const GOOD_ACCURACY_M      = 50;              // akurasi dianggap cukup baik
const IMPROVE_STEP_M       = 15;              // kirim pembaruan hanya bila lebih akurat >= 15 m
const REFINE_WINDOW_MS     = 3 * 60 * 1000;   // lama menyempurnakan lokasi setelah terkirim
const RETRY_MS             = 8 * 1000;        // jeda coba ulang kirim
const POLL_MS              = 15 * 1000;       // cadangan: minta titik manual tiap 15 dtk
const MAX_INITIAL_AGE_MS   = 2 * 60 * 1000;   // titik dari halaman dipakai bila belum lewat 2 menit
const JOB_TTL_MS           = 30 * 60 * 1000;  // pending lebih tua dari 30 menit dibuang saat resume

const MSG_WAITING =
  'Menunggu sinyal GPS. Laporan sudah tersimpan dan akan terkirim otomatis begitu lokasi didapat. Tetap buka aplikasi ini.';
const MSG_SENDING = 'Mengirim laporan...';
const MSG_RETRY   =
  'Laporan tersimpan tetapi belum terkirim (jaringan bermasalah). Mencoba lagi otomatis...';
const MSG_DONE    = 'Laporan terkirim.';

function sentMessage(accuracy: number | null): string {
  if (accuracy === null) return 'Laporan terkirim. Lokasi masih disempurnakan.';
  return `Laporan terkirim. Lokasi masih disempurnakan (akurasi sekitar ${Math.round(accuracy)} m).`;
}

// ─────────────────────────────────────────
// STORE (dibaca halaman lewat useSyncExternalStore)
// ─────────────────────────────────────────

const INITIAL_STATE: SosOutboxState = { phase: 'idle', message: '', accuracy: null };

let state: SosOutboxState = INITIAL_STATE;
const listeners = new Set<() => void>();

function setState(next: Partial<SosOutboxState>): void {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

export function subscribeSosOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSosOutboxSnapshot(): SosOutboxState {
  return state;
}

export function getSosOutboxServerSnapshot(): SosOutboxState {
  return INITIAL_STATE;
}

// ─────────────────────────────────────────
// STATE INTERNAL (di luar React)
// ─────────────────────────────────────────

let job: PendingJob | null = null;
let latest: BridgePosition | null = null;
let busy = false;
let retryAfter = 0;

let engineRunning = false;
let generation = 0;
let watchId: string | number | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let finishTimer: ReturnType<typeof setTimeout> | null = null;

// ─────────────────────────────────────────
// PENYIMPANAN LOKAL
// ─────────────────────────────────────────

function saveJob(): void {
  try {
    if (job) localStorage.setItem(STORAGE_KEY, JSON.stringify(job));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage tidak tersedia: lanjut tanpa persist */
  }
}

function clearStoredJob(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage tidak tersedia */
  }
}

function loadJob(): PendingJob | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingJob> | null;
    if (
      !parsed ||
      typeof parsed.category !== 'string' ||
      !CATEGORIES.includes(parsed.category) ||
      typeof parsed.createdAt !== 'number'
    ) {
      return null;
    }
    return {
      category:     parsed.category as SosCategory,
      description:  typeof parsed.description === 'string' ? parsed.description : undefined,
      createdAt:    parsed.createdAt,
      sosId:        typeof parsed.sosId === 'string' ? parsed.sosId : null,
      bestAccuracy: typeof parsed.bestAccuracy === 'number' ? parsed.bestAccuracy : null,
      refineUntil:  typeof parsed.refineUntil === 'number' ? parsed.refineUntil : null,
    };
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────
// JARINGAN
// ─────────────────────────────────────────

async function callApi(
  url: string,
  method: 'POST' | 'PATCH',
  body: unknown,
): Promise<{ ok: boolean; status: number; data: ApiResult } | null> {
  try {
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as ApiResult;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return null; // jaringan putus
  }
}

// ─────────────────────────────────────────
// MESIN GPS
// ─────────────────────────────────────────

function onPosition(pos: BridgePosition): void {
  latest = pos;
  void process();
}

function onGpsError(): void {
  if (state.phase === 'waiting_gps') {
    setState({ message: MSG_WAITING });
  }
}

async function startEngine(): Promise<void> {
  if (engineRunning) return;
  engineRunning = true;
  const myGeneration = ++generation;

  // Cadangan: minta titik manual berkala, kalau-kalau watcher diam.
  pollTimer = setInterval(() => {
    void getCurrentPosition(onPosition, onGpsError, {
      enableHighAccuracy: true,
      timeout: 10000,
    });
  }, POLL_MS);

  const id = await watchPosition(onPosition, onGpsError, {
    enableHighAccuracy: true,
    timeout: 15000,
  });

  // Mesin dihentikan sebelum watcher selesai dibuat -> bersihkan watcher ini.
  if (!engineRunning || myGeneration !== generation) {
    void clearWatch(id).catch(() => undefined);
    return;
  }
  watchId = id;
}

function stopEngine(): void {
  engineRunning = false;
  generation++;

  const id = watchId;
  watchId = null;
  void clearWatch(id).catch(() => undefined);

  if (pollTimer)   clearInterval(pollTimer);
  if (retryTimer)  clearTimeout(retryTimer);
  if (finishTimer) clearTimeout(finishTimer);
  pollTimer = null;
  retryTimer = null;
  finishTimer = null;
}

// ─────────────────────────────────────────
// ALUR KIRIM
// ─────────────────────────────────────────

function finish(): void {
  stopEngine();
  job = null;
  clearStoredJob();
  setState({ phase: 'done', message: MSG_DONE });
}

function failJob(message: string): void {
  stopEngine();
  job = null;
  clearStoredJob();
  setState({ phase: 'failed', message });
}

function scheduleFinish(at: number): void {
  if (finishTimer) clearTimeout(finishTimer);
  finishTimer = setTimeout(() => {
    finishTimer = null;
    if (job && job.sosId) finish();
  }, Math.max(0, at - Date.now()));
}

function scheduleRetry(): void {
  retryAfter = Date.now() + RETRY_MS - 200;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void process();
  }, RETRY_MS);
}

async function sendInitial(pos: BridgePosition): Promise<void> {
  const current = job;
  if (!current) return;

  setState({ phase: 'sending', message: MSG_SENDING });

  const result = await callApi('/api/v1/sos', 'POST', {
    category:    current.category,
    description: current.description,
    latitude:    pos.coords.latitude,
    longitude:   pos.coords.longitude,
  });

  if (job !== current) return; // direset saat menunggu respons

  // Masalah jaringan / server: simpan dan coba lagi.
  if (!result || result.status >= 500) {
    setState({ phase: 'retrying', message: MSG_RETRY });
    scheduleRetry();
    return;
  }

  const sosId = result.data.data?.sos_id;

  // Ditolak server (login habis, data tidak valid, dll.): tidak ada gunanya diulang.
  if (!result.ok || !result.data.success || !sosId) {
    const message =
      result.status === 401
        ? 'Sesi login berakhir. Masuk lagi lalu kirim ulang laporan.'
        : typeof result.data.error === 'string'
          ? result.data.error
          : 'Laporan ditolak server. Periksa data lalu coba lagi.';
    failJob(message);
    return;
  }

  current.sosId        = sosId;
  current.bestAccuracy = pos.coords.accuracy;
  current.refineUntil  = Date.now() + REFINE_WINDOW_MS;
  saveJob();

  if (pos.coords.accuracy <= GOOD_ACCURACY_M) {
    finish();
    return;
  }

  setState({
    phase: 'sent',
    accuracy: pos.coords.accuracy,
    message: sentMessage(pos.coords.accuracy),
  });
  scheduleFinish(current.refineUntil);
}

async function maybeRefine(pos: BridgePosition): Promise<void> {
  const current = job;
  if (!current || !current.sosId) return;

  if (current.refineUntil !== null && Date.now() >= current.refineUntil) {
    finish();
    return;
  }

  const best = current.bestAccuracy ?? Number.POSITIVE_INFINITY;
  if (pos.coords.accuracy > best - IMPROVE_STEP_M) return; // belum cukup lebih baik

  const result = await callApi(`/api/v1/sos/${current.sosId}/location`, 'PATCH', {
    latitude:  pos.coords.latitude,
    longitude: pos.coords.longitude,
  });

  if (job !== current) return;

  // Laporan sudah diselesaikan admin: berhenti memperbarui.
  if (result && result.status === 404) {
    finish();
    return;
  }

  // Gagal sementara: abaikan, akan dicoba lagi pada titik yang lebih baik berikutnya.
  if (!result || !result.ok) return;

  current.bestAccuracy = pos.coords.accuracy;
  saveJob();

  if (pos.coords.accuracy <= GOOD_ACCURACY_M) {
    finish();
    return;
  }

  setState({
    accuracy: pos.coords.accuracy,
    message: sentMessage(pos.coords.accuracy),
  });
}

async function process(): Promise<void> {
  if (busy || !job || !latest) return;
  if (!job.sosId && Date.now() < retryAfter) return; // tunggu jeda coba ulang

  busy = true;
  const pos = latest;
  try {
    if (!job.sosId) await sendInitial(pos);
    else await maybeRefine(pos);
  } finally {
    busy = false;
  }

  // Ada titik yang lebih baru masuk saat sibuk: proses lagi.
  if (job && latest && latest !== pos && engineRunning) {
    void process();
  }
}

// ─────────────────────────────────────────
// API PUBLIK
// ─────────────────────────────────────────

/** Dipanggil saat pegawai menekan "Kirim Laporan Darurat". */
export function submitSos(input: {
  category: SosCategory;
  description?: string;
  initialPosition?: BridgePosition | null;
}): void {
  if (job) return; // sudah ada laporan yang sedang diproses

  job = {
    category:     input.category,
    description:  input.description?.trim() || undefined,
    createdAt:    Date.now(),
    sosId:        null,
    bestAccuracy: null,
    refineUntil:  null,
  };
  saveJob();

  const initial = input.initialPosition ?? null;
  latest =
    initial && Date.now() - initial.timestamp <= MAX_INITIAL_AGE_MS ? initial : null;
  retryAfter = 0;

  setState({ phase: 'waiting_gps', message: MSG_WAITING, accuracy: null });
  void startEngine();
  if (latest) void process();
}

/** Dipanggil saat halaman SOS dibuka: lanjutkan laporan yang tertunda (misal aplikasi sempat ditutup). */
export function resumePendingSos(): void {
  if (job || engineRunning) return;

  const stored = loadJob();
  if (!stored) return;

  if (Date.now() - stored.createdAt > JOB_TTL_MS) {
    clearStoredJob();
    return;
  }

  const refineUntil = stored.refineUntil ?? 0;
  if (stored.sosId && Date.now() >= refineUntil) {
    clearStoredJob(); // sudah terkirim dan masa penyempurnaan habis
    return;
  }

  job = stored;
  latest = null;
  retryAfter = 0;

  if (stored.sosId) {
    setState({
      phase: 'sent',
      accuracy: stored.bestAccuracy,
      message: sentMessage(stored.bestAccuracy),
    });
    scheduleFinish(refineUntil);
  } else {
    setState({ phase: 'waiting_gps', message: MSG_WAITING, accuracy: null });
  }

  void startEngine();
}

/** Kembali ke form kosong setelah laporan selesai ('done') atau ditolak ('failed'). */
export function resetSosOutbox(): void {
  if (job) return; // jangan reset saat masih ada laporan berjalan
  setState({ phase: 'idle', message: '', accuracy: null });
}