import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadBoard, saveEntry, clearBoard, boardAsText, loadArchive,
  ensureRollover, loadBest, saveBest, loadOpStats,
  countSessionStart, countScoreSaved, setTodayOverrideForTest,
  type BoardEntry,
} from "../src/store";

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  snapshot() { return JSON.stringify([...this.m.entries()].sort()); }
}
let storage: MemStorage;

function entry(id: string, compositeScore: number, initials = "ACE"): BoardEntry {
  return {
    initials, composite: compositeScore,
    flick: Math.floor(compositeScore / 3), react: Math.floor(compositeScore / 3),
    track: compositeScore - 2 * Math.floor(compositeScore / 3),
    grade: "B", timestamp: 1700000000000, sessionId: id,
  };
}

beforeEach(() => {
  storage = new MemStorage();
  vi.stubGlobal("localStorage", storage);
  setTodayOverrideForTest("2026-12-12");
});

describe("leaderboard", () => {
  it("starts empty", () => expect(loadBoard()).toEqual([]));
  it("saves and ranks entries by composite, descending", () => {
    saveEntry(entry("a", 500));
    const { board, rank } = saveEntry(entry("b", 800));
    expect(rank).toBe(1);
    expect(board.map((e) => e.sessionId)).toEqual(["b", "a"]);
  });
  it("keeps only the top 10", () => {
    for (let i = 0; i < 14; i++) saveEntry(entry(`s${i}`, 100 + i * 50));
    const board = loadBoard();
    expect(board.length).toBe(10);
    expect(board[0].composite).toBe(750);
    expect(board[9].composite).toBe(300);
  });
  it("duplicate sessionId is saved exactly once", () => {
    saveEntry(entry("dup", 600));
    const again = saveEntry(entry("dup", 600));
    expect(again.board.length).toBe(1);
    expect(again.rank).toBe(1);
  });
  it("clearBoard empties the board", () => {
    saveEntry(entry("a", 500));
    clearBoard();
    expect(loadBoard()).toEqual([]);
  });
  it("corrupt stored JSON loads as empty, never throws", () => {
    storage.setItem("pulsetriad.v1.board.today", "{not json");
    expect(loadBoard()).toEqual([]);
  });
  it("boardAsText renders header, ranks and padded scores", () => {
    saveEntry(entry("a", 725, "AJE"));
    const text = boardAsText();
    expect(text).toContain("TODAY'S BOARD · 2026-12-12");
    expect(text).toContain("1. AJE · 725");
  });
  it("boardAsText on empty board says so", () => {
    expect(boardAsText()).toContain("No scores yet today.");
  });
});

describe("daily rollover and Yesterday's Top 3", () => {
  it("archives top 3 of the past day and resets today", () => {
    saveEntry(entry("a", 900));
    saveEntry(entry("b", 800));
    saveEntry(entry("c", 700));
    saveEntry(entry("d", 600));
    setTodayOverrideForTest("2026-12-13");
    expect(ensureRollover()).toBe(true);
    const arch = loadArchive();
    expect(arch?.date).toBe("2026-12-12");
    expect(arch?.entries.map((e) => e.sessionId)).toEqual(["a", "b", "c"]);
    expect(loadBoard()).toEqual([]);
  });
  it("rollover happens exactly once per past date", () => {
    saveEntry(entry("a", 900));
    setTodayOverrideForTest("2026-12-13");
    ensureRollover();
    const first = storage.snapshot();
    expect(ensureRollover()).toBe(false);
    expect(storage.snapshot()).toBe(first);
  });
  it("same-day board is untouched", () => {
    saveEntry(entry("a", 900));
    expect(ensureRollover()).toBe(false);
    expect(loadBoard().length).toBe(1);
  });
  it("clock moving backwards does not wipe the board", () => {
    saveEntry(entry("a", 900));
    setTodayOverrideForTest("2026-12-11");
    expect(ensureRollover()).toBe(false);
  });
  it("empty past day archives nothing", () => {
    storage.setItem("pulsetriad.v1.board.today", JSON.stringify({ date: "2026-12-10", entries: [] }));
    expect(ensureRollover()).toBe(true);
    expect(loadArchive()).toBeNull();
  });
});

describe("personal best and operator stats", () => {
  it("best starts at 0 and only rises", () => {
    expect(loadBest()).toBe(0);
    saveBest(500);
    saveBest(300);
    expect(loadBest()).toBe(500);
    saveBest(700);
    expect(loadBest()).toBe(700);
  });
  it("operator counters accumulate for today", () => {
    countSessionStart(); countSessionStart(); countScoreSaved();
    const s = loadOpStats();
    expect(s).toEqual({ date: "2026-12-12", sessions: 2, saved: 1 });
  });
  it("operator stats reset on a new day", () => {
    countSessionStart();
    setTodayOverrideForTest("2026-12-13");
    expect(loadOpStats()).toEqual({ date: "2026-12-13", sessions: 0, saved: 0 });
  });
});
