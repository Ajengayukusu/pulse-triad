
// Local-only leaderboard storage. Nothing leaves the machine.
import type { Grade } from "./scoring";
import type { ChampionPace, GhostSample, PaceSample } from "./pace";

export interface BoardEntry {
  initials: string; composite: number; flick: number; react: number; track: number;
  grade: Grade; timestamp: number; sessionId: string;
}
export const BOARD_KEY = "pulsetriad.v1.board.today";
const KEY = BOARD_KEY;
const ARCHIVE_KEY = "pulsetriad.v1.board.archive";
const BEST_KEY = "pulsetriad.v1.personal.best";
const OP_KEY = "pulsetriad.v1.operator";
const CHAMPION_KEY = "pulsetriad.v1.champion.pace";
const PIN_KEY = "pulsetriad.v1.operator.pin";

// The board day is the LOCAL calendar day: a booth board rolls over at local
// midnight, not at UTC midnight.
function localToday(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
// QA-ONLY date override: lets automated tests simulate a midnight rollover
// without waiting for one. Never set in normal play (null = real date).
let todayOverride: string | null = null;
export function setTodayOverrideForTest(d: string | null): void { todayOverride = d; }
function today(): string { return todayOverride ?? localToday(); }
export function todayString(): string { return today(); }

// ---------- Yesterday's Top 3 archive ----------
// When a new day starts, the previous day's top 3 is archived exactly once
// and today's board starts empty. The archive is what the display view shows
// as its "YESTERDAY'S TOP 3" line.
export interface BoardArchive { date: string; entries: BoardEntry[]; }
export function loadArchive(): BoardArchive | null {
  try {
    const raw = localStorage.getItem(ARCHIVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BoardArchive;
    if (typeof parsed.date !== "string" || !Array.isArray(parsed.entries)) return null;
    return parsed;
  } catch { return null; }
}
// Checks whether the stored board belongs to a past day; if so, archives its
// top 3 (once per past date) and resets the board for today. Returns true when
// a rollover happened so callers can re-render.
export function ensureRollover(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { date?: unknown; entries?: unknown };
    if (typeof parsed.date !== "string") return false;
    const t = today();
    if (parsed.date >= t) return false; // same day, or clock moved backwards
    const entries = Array.isArray(parsed.entries) ? (parsed.entries as BoardEntry[]) : [];
    if (entries.length) {
      const existing = loadArchive();
      if (!existing || existing.date !== parsed.date) {
        const top3 = [...entries].sort((a, b) => b.composite - a.composite).slice(0, 3);
        localStorage.setItem(ARCHIVE_KEY, JSON.stringify({ date: parsed.date, entries: top3 }));
      }
    }
    localStorage.setItem(KEY, JSON.stringify({ date: t, entries: [] }));
    return true;
  } catch { return false; }
}

export function loadBoard(): BoardEntry[] {
  ensureRollover();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { date: string; entries: BoardEntry[] };
    if (parsed.date !== today() || !Array.isArray(parsed.entries)) return [];
    return parsed.entries;
  } catch { return []; }
}
export function saveEntry(entry: BoardEntry): { board: BoardEntry[]; rank: number } {
  const board = loadBoard();
  if (board.some((e) => e.sessionId === entry.sessionId)) {
    return { board, rank: board.findIndex((e) => e.sessionId === entry.sessionId) + 1 };
  }
  board.push(entry);
  board.sort((a, b) => b.composite - a.composite);
  const top = board.slice(0, 10);
  try { localStorage.setItem(KEY, JSON.stringify({ date: today(), entries: top })); } catch { /* storage full/blocked: game continues */ }
  return { board: top, rank: top.findIndex((e) => e.sessionId === entry.sessionId) + 1 };
}
export function clearBoard(): void {
  // Clearing today's board also clears the champion pace: the pace belongs
  // to the board's #1, so it must not outlive the board it came from.
  // (Midnight rollover is different: it archives the board but keeps the
  // champion pace available as yesterday's pace to race.)
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  clearChampionPace();
}

// ---------- Champion pace (see src/pace.ts) ----------
// Stored only when a saved score ranks #1 on today's board. Loaded for
// racing: today's champion if there is one, otherwise yesterday's champion
// labelled as such (isYesterday), otherwise none. A pace older than
// yesterday (or dated in the future) is not raced.
export interface LoadedChampionPace extends ChampionPace { isYesterday: boolean; }

function yesterdayOf(dateString: string): string {
  const [y, m, d] = dateString.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) - 86400000);
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}
function cleanSamples(samples: unknown): PaceSample[] {
  if (!Array.isArray(samples)) return [];
  return samples
    .filter((s): s is PaceSample =>
      typeof s === "object" && s !== null &&
      Number.isFinite((s as PaceSample).t) && Number.isFinite((s as PaceSample).score) &&
      (s as PaceSample).t >= 0)
    .map((s) => ({ t: s.t, score: Math.max(0, Math.min(999, s.score)) }))
    .sort((a, b) => a.t - b.t)
    .slice(0, 1000);
}
// Ghost cursor samples are cleaned the same defensive way as pace samples:
// non-finite or malformed entries dropped, time clamped to the 0-90 trial
// clock, positions clamped to playfield fractions, sorted, and capped
// (10 Hz over 90 seconds is about 900 samples, so 1200 is headroom).
// A pace saved before the ghost existed has no ghost field and loads as
// pace only.
function cleanGhost(ghost: unknown): GhostSample[] {
  if (!Array.isArray(ghost)) return [];
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  return ghost
    .filter((s): s is GhostSample =>
      typeof s === "object" && s !== null &&
      Number.isFinite((s as GhostSample).t) &&
      Number.isFinite((s as GhostSample).x) &&
      Number.isFinite((s as GhostSample).y))
    .map((s) => ({ t: Math.max(0, Math.min(90, s.t)), x: clamp01(s.x), y: clamp01(s.y) }))
    .sort((a, b) => a.t - b.t)
    .slice(0, 1200);
}
export function saveChampionPace(pace: ChampionPace): void {
  const ghost = cleanGhost(pace.ghost);
  const clean: ChampionPace = {
    date: pace.date,
    initials: pace.initials,
    composite: pace.composite,
    samples: cleanSamples(pace.samples),
    ...(ghost.length ? { ghost } : {}),
  };
  if (!clean.samples.length) return; // nothing to race: do not store an empty pace
  try { localStorage.setItem(CHAMPION_KEY, JSON.stringify(clean)); } catch { /* storage full/blocked: game continues */ }
}
export function loadChampionPace(): LoadedChampionPace | null {
  try {
    const raw = localStorage.getItem(CHAMPION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ChampionPace>;
    if (typeof parsed.date !== "string" || typeof parsed.initials !== "string" ||
        typeof parsed.composite !== "number" || !Number.isFinite(parsed.composite)) return null;
    const samples = cleanSamples(parsed.samples);
    if (!samples.length) return null;
    const ghost = cleanGhost(parsed.ghost);
    const ghostPart = ghost.length ? { ghost } : {};
    const t = today();
    if (parsed.date === t) return { date: parsed.date, initials: parsed.initials, composite: parsed.composite, samples, ...ghostPart, isYesterday: false };
    if (parsed.date === yesterdayOf(t)) return { date: parsed.date, initials: parsed.initials, composite: parsed.composite, samples, ...ghostPart, isYesterday: true };
    return null; // stale (older than yesterday) or future-dated: not raced
  } catch { return null; }
}
export function clearChampionPace(): void {
  try { localStorage.removeItem(CHAMPION_KEY); } catch { /* ignore */ }
}

// ---------- Operator PIN (optional deterrent) ----------
// The PIN is stored only as a cyrb53 hash, never in plain text. Honest
// limit: this is a deterrent against casual players opening the operator
// panel on a booth machine, not real security. Anyone with access to the
// browser's localStorage / devtools can read or delete the hash, and a short
// PIN hash can be brute-forced offline. Do not reuse a PIN that protects
// anything else.
export function hashPin(pin: string): string {
  // cyrb53, seeded with a fixed app salt so the stored value is not a bare
  // hash of a short digit string.
  let h1 = 0xdeadbeef ^ 0x70756c73; // "puls"
  let h2 = 0x41c6ce57 ^ 0x65747269; // "etri"
  for (let i = 0; i < pin.length; i++) {
    const ch = pin.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}
export function hasOperatorPin(): boolean {
  try { return !!localStorage.getItem(PIN_KEY); } catch { return false; }
}
export function setOperatorPin(pin: string | null): void {
  try {
    if (pin) localStorage.setItem(PIN_KEY, hashPin(pin));
    else localStorage.removeItem(PIN_KEY);
  } catch { /* ignore */ }
}
export function verifyOperatorPin(pin: string): boolean {
  try {
    const stored = localStorage.getItem(PIN_KEY);
    return !!stored && stored === hashPin(pin);
  } catch { return false; }
}

// Plain-text rendering of today's board, for the operator "Copy results as
// text" export (staff paste it wherever the venue posts scores).
export function boardAsText(): string {
  const board = loadBoard();
  const header = `PULSE TRIAD — TODAY'S BOARD · ${today()}`;
  if (!board.length) return `${header}\nNo scores yet today.`;
  const lines = board.map((e, i) =>
    `${i + 1}. ${e.initials} · ${String(e.composite).padStart(3, "0")} · ${e.grade} · FLICK ${String(e.flick).padStart(3, "0")} / REACT ${String(e.react).padStart(3, "0")} / TRACK ${String(e.track).padStart(3, "0")}`);
  return [header, ...lines].join("\n");
}

// CSV rendering of today's board, for the operator "Download CSV" export
// (spreadsheet-friendly version of boardAsText). Fields containing a comma,
// quote or newline are quoted with internal quotes doubled (RFC 4180).
export function csvField(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
export function boardAsCsv(entries: BoardEntry[] = loadBoard()): string {
  const header = "rank,initials,composite,flick,react,track,grade,date,timestamp";
  const lines = entries.map((e, i) => [
    i + 1, e.initials, e.composite, e.flick, e.react, e.track, e.grade,
    today(), new Date(e.timestamp).toISOString(),
  ].map(csvField).join(","));
  return [header, ...lines].join("\r\n") + "\r\n";
}

// ---------- Operator stats (today only) ----------
export interface OpStats { date: string; sessions: number; saved: number; }
export function loadOpStats(): OpStats {
  try {
    const raw = localStorage.getItem(OP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as OpStats;
      if (parsed.date === today()) return { date: parsed.date, sessions: parsed.sessions | 0, saved: parsed.saved | 0 };
    }
  } catch { /* fall through to fresh stats */ }
  return { date: today(), sessions: 0, saved: 0 };
}
function writeOpStats(s: OpStats): void {
  try { localStorage.setItem(OP_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export function countSessionStart(): void { const s = loadOpStats(); s.sessions++; writeOpStats(s); }
export function countScoreSaved(): void { const s = loadOpStats(); s.saved++; writeOpStats(s); }

export function loadBest(): number {
  try { return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0; } catch { return 0; }
}
export function saveBest(v: number): void {
  try { if (v > loadBest()) localStorage.setItem(BEST_KEY, String(v)); } catch { /* ignore */ }
}
