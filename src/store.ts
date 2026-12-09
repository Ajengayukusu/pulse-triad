
// Local-only leaderboard storage. Nothing leaves the machine.
import type { Grade } from "./scoring";

export interface BoardEntry {
  initials: string; composite: number; flick: number; react: number; track: number;
  grade: Grade; timestamp: number; sessionId: string;
}
export const BOARD_KEY = "pulsetriad.v1.board.today";
const KEY = BOARD_KEY;
const ARCHIVE_KEY = "pulsetriad.v1.board.archive";
const BEST_KEY = "pulsetriad.v1.personal.best";
const OP_KEY = "pulsetriad.v1.operator";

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
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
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
