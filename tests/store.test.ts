import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadBoard, saveEntry, clearBoard, boardAsText, boardAsCsv, csvField, loadArchive,
  ensureRollover, loadBest, saveBest, loadOpStats,
  countSessionStart, countScoreSaved, setTodayOverrideForTest,
  saveChampionPace, loadChampionPace, clearChampionPace,
  hashPin, hasOperatorPin, setOperatorPin, verifyOperatorPin,
  type BoardEntry,
} from "../src/store";
import type { ChampionPace } from "../src/pace";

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

describe("champion pace storage", () => {
  const pace = (date: string): ChampionPace => ({
    date, initials: "AAA", composite: 812,
    samples: [{ t: 0, score: 0 }, { t: 45, score: 425 }, { t: 90, score: 812 }],
  });
  it("saves and loads today's champion pace", () => {
    saveChampionPace(pace("2026-12-12"));
    const loaded = loadChampionPace();
    expect(loaded?.initials).toBe("AAA");
    expect(loaded?.composite).toBe(812);
    expect(loaded?.isYesterday).toBe(false);
    expect(loaded?.samples).toHaveLength(3);
  });
  it("falls back to yesterday's champion, labelled as such", () => {
    saveChampionPace(pace("2026-12-11"));
    const loaded = loadChampionPace();
    expect(loaded?.date).toBe("2026-12-11");
    expect(loaded?.isYesterday).toBe(true);
  });
  it("yesterday fallback crosses month and year boundaries", () => {
    setTodayOverrideForTest("2027-01-01");
    saveChampionPace(pace("2026-12-31"));
    expect(loadChampionPace()?.isYesterday).toBe(true);
  });
  it("a pace older than yesterday is not raced", () => {
    saveChampionPace(pace("2026-12-10"));
    expect(loadChampionPace()).toBeNull();
  });
  it("a future-dated pace is not raced", () => {
    saveChampionPace(pace("2026-12-13"));
    expect(loadChampionPace()).toBeNull();
  });
  it("clearing the board clears the champion pace", () => {
    saveEntry(entry("a", 812));
    saveChampionPace(pace("2026-12-12"));
    clearBoard();
    expect(loadBoard()).toEqual([]);
    expect(loadChampionPace()).toBeNull();
  });
  it("clearChampionPace removes only the pace", () => {
    saveEntry(entry("a", 812));
    saveChampionPace(pace("2026-12-12"));
    clearChampionPace();
    expect(loadChampionPace()).toBeNull();
    expect(loadBoard()).toHaveLength(1);
  });
  it("midnight rollover keeps yesterday's pace raceable", () => {
    saveEntry(entry("a", 812));
    saveChampionPace(pace("2026-12-12"));
    setTodayOverrideForTest("2026-12-13");
    expect(ensureRollover()).toBe(true);
    const loaded = loadChampionPace();
    expect(loaded?.isYesterday).toBe(true);
    expect(loaded?.initials).toBe("AAA");
  });
  it("an empty-samples pace is not stored", () => {
    saveChampionPace({ date: "2026-12-12", initials: "AAA", composite: 0, samples: [] });
    expect(loadChampionPace()).toBeNull();
  });
  it("corrupt or invalid stored pace loads as null, never throws", () => {
    storage.setItem("pulsetriad.v1.champion.pace", "{not json");
    expect(loadChampionPace()).toBeNull();
    storage.setItem("pulsetriad.v1.champion.pace", JSON.stringify({ date: "2026-12-12", initials: "AAA", composite: "812", samples: [] }));
    expect(loadChampionPace()).toBeNull();
  });
  it("samples are sorted, clamped and junk-filtered on save", () => {
    saveChampionPace({
      date: "2026-12-12", initials: "AAA", composite: 812,
      samples: [
        { t: 90, score: 5000 },
        { t: 0, score: -5 },
        { t: Number.NaN, score: 100 },
      ],
    });
    expect(loadChampionPace()?.samples).toEqual([
      { t: 0, score: 0 },
      { t: 90, score: 999 },
    ]);
  });
  it("ghost cursor samples save and load with the pace", () => {
    saveChampionPace({
      ...pace("2026-12-12"),
      ghost: [{ t: 0, x: 0.1, y: 0.2 }, { t: 45, x: 0.5, y: 0.5 }, { t: 90, x: 0.9, y: 0.8 }],
    });
    expect(loadChampionPace()?.ghost).toEqual([
      { t: 0, x: 0.1, y: 0.2 }, { t: 45, x: 0.5, y: 0.5 }, { t: 90, x: 0.9, y: 0.8 },
    ]);
  });
  it("a pace saved without a ghost still loads, pace only", () => {
    // Shape stored before the ghost existed: no ghost field at all.
    storage.setItem("pulsetriad.v1.champion.pace", JSON.stringify(pace("2026-12-12")));
    const loaded = loadChampionPace();
    expect(loaded?.composite).toBe(812);
    expect(loaded?.ghost).toBeUndefined();
  });
  it("ghost samples are sorted, clamped and junk-filtered on save and load", () => {
    saveChampionPace({
      ...pace("2026-12-12"),
      ghost: [
        { t: 120, x: 1.7, y: -0.4 },
        { t: -3, x: 0.25, y: 0.75 },
        { t: Number.NaN, x: 0.5, y: 0.5 },
        { t: 10, x: Number.POSITIVE_INFINITY, y: 0.5 },
      ],
    });
    expect(loadChampionPace()?.ghost).toEqual([
      { t: 0, x: 0.25, y: 0.75 },
      { t: 90, x: 1, y: 0 },
    ]);
    // Corrupt ghost in storage never breaks the pace itself.
    storage.setItem("pulsetriad.v1.champion.pace", JSON.stringify({
      ...pace("2026-12-12"), ghost: "not-an-array",
    }));
    const loaded = loadChampionPace();
    expect(loaded?.composite).toBe(812);
    expect(loaded?.ghost).toBeUndefined();
  });
  it("an empty ghost is not stored as a field", () => {
    saveChampionPace({ ...pace("2026-12-12"), ghost: [] });
    expect(loadChampionPace()?.ghost).toBeUndefined();
    expect(storage.snapshot()).not.toContain("ghost");
  });
});

describe("board CSV export", () => {
  it("renders header and ranked rows", () => {
    saveEntry(entry("a", 725, "AJE"));
    saveEntry(entry("b", 800, "BOB"));
    const lines = boardAsCsv().trimEnd().split("\r\n");
    expect(lines[0]).toBe("rank,initials,composite,flick,react,track,grade,date,timestamp");
    expect(lines[1]).toContain("1,BOB,800,");
    expect(lines[1]).toContain(",2026-12-12,");
    expect(lines[2]).toContain("2,AJE,725,");
  });
  it("empty board is header only", () => {
    expect(boardAsCsv()).toBe("rank,initials,composite,flick,react,track,grade,date,timestamp\r\n");
  });
  it("quotes fields containing commas, quotes and newlines", () => {
    expect(csvField("plain")).toBe("plain");
    expect(csvField(42)).toBe("42");
    expect(csvField("A,B")).toBe('"A,B"');
    expect(csvField('A"B')).toBe('"A""B"');
    expect(csvField("A\nB")).toBe('"A\nB"');
    const weird = { ...entry("x", 100), initials: 'A,"B' };
    expect(boardAsCsv([weird])).toContain('"A,""B"');
  });
});

describe("operator PIN (deterrent, hashed)", () => {
  it("no PIN by default, and nothing verifies", () => {
    expect(hasOperatorPin()).toBe(false);
    expect(verifyOperatorPin("1234")).toBe(false);
  });
  it("set, verify, change and remove", () => {
    setOperatorPin("97531");
    expect(hasOperatorPin()).toBe(true);
    expect(verifyOperatorPin("97531")).toBe(true);
    expect(verifyOperatorPin("97532")).toBe(false);
    expect(verifyOperatorPin("")).toBe(false);
    setOperatorPin("2468");
    expect(verifyOperatorPin("97531")).toBe(false);
    expect(verifyOperatorPin("2468")).toBe(true);
    setOperatorPin(null);
    expect(hasOperatorPin()).toBe(false);
    expect(verifyOperatorPin("2468")).toBe(false);
  });
  it("the stored value is a hash, never the PIN itself", () => {
    setOperatorPin("97531");
    const stored = storage.getItem("pulsetriad.v1.operator.pin");
    expect(stored).toBeTruthy();
    expect(stored).not.toBe("97531");
    expect(stored).toBe(hashPin("97531"));
  });
  it("hashPin is deterministic and PIN-sensitive", () => {
    expect(hashPin("1234")).toBe(hashPin("1234"));
    expect(hashPin("1234")).not.toBe(hashPin("1235"));
  });
});
