import { describe, it, expect } from "vitest";
import {
  scoreFlick, scoreReact, scoreTrack, composite,
  gradeFromFraction, gradeForScore, titleFor, weakestVerdict, median,
} from "../src/scoring";

describe("scoreFlick (0-333)", () => {
  it("perfect play scores 333", () => {
    expect(scoreFlick({ hits: 20, shots: 20, avgTimeToHitMs: 250, bestStreak: 20 })).toBe(333);
  });
  it("no hits and no shots scores 0", () => {
    expect(scoreFlick({ hits: 0, shots: 0, avgTimeToHitMs: 0, bestStreak: 0 })).toBe(0);
  });
  it("hits beyond the 20 cap do not overflow", () => {
    expect(scoreFlick({ hits: 40, shots: 40, avgTimeToHitMs: 100, bestStreak: 40 })).toBeLessThanOrEqual(333);
  });
  it("accuracy matters: same hits, more misses scores lower", () => {
    const clean = scoreFlick({ hits: 15, shots: 15, avgTimeToHitMs: 400, bestStreak: 5 });
    const sloppy = scoreFlick({ hits: 15, shots: 30, avgTimeToHitMs: 400, bestStreak: 5 });
    expect(clean).toBeGreaterThan(sloppy);
  });
  it("speed matters: faster average scores higher", () => {
    const fast = scoreFlick({ hits: 15, shots: 18, avgTimeToHitMs: 300, bestStreak: 5 });
    const slow = scoreFlick({ hits: 15, shots: 18, avgTimeToHitMs: 600, bestStreak: 5 });
    expect(fast).toBeGreaterThan(slow);
  });
  it("average player lands in a sane mid band", () => {
    const s = scoreFlick({ hits: 12, shots: 18, avgTimeToHitMs: 500, bestStreak: 4 });
    expect(s).toBeGreaterThan(120);
    expect(s).toBeLessThan(260);
  });
});

describe("scoreReact (0-333)", () => {
  it("zero rounds scores 0", () => {
    expect(scoreReact({ medianMs: 0, bestMs: 0, faults: 0, rounds: 0 })).toBe(0);
  });
  it("elite 195ms median reaches S band", () => {
    const s = scoreReact({ medianMs: 195, bestMs: 170, faults: 0, rounds: 12 });
    expect(gradeForScore(s)).toBe("S");
  });
  it("480ms median is the zero point (only the fault-free bonus remains)", () => {
    expect(scoreReact({ medianMs: 480, bestMs: 400, faults: 0, rounds: 10 })).toBe(Math.round(0.07 * 333));
  });
  it("slower than 480ms never goes negative", () => {
    expect(scoreReact({ medianMs: 900, bestMs: 700, faults: 3, rounds: 10 })).toBe(0);
  });
  it("each fault costs points", () => {
    const clean = scoreReact({ medianMs: 300, bestMs: 250, faults: 0, rounds: 12 });
    const faulty = scoreReact({ medianMs: 300, bestMs: 250, faults: 2, rounds: 12 });
    expect(clean - faulty).toBeGreaterThanOrEqual(40);
  });
  it("normal 340ms median is not graded D (Phase 3 tuning)", () => {
    expect(gradeForScore(scoreReact({ medianMs: 340, bestMs: 300, faults: 0, rounds: 12 }))).not.toBe("D");
  });
});

describe("scoreTrack (0-333)", () => {
  it("perfect tracking scores 333", () => {
    expect(scoreTrack({ onTargetPct: 100, longestHoldS: 30, smoothness: 1 })).toBe(333);
  });
  it("never on target scores only smoothness share", () => {
    expect(scoreTrack({ onTargetPct: 0, longestHoldS: 0, smoothness: 0 })).toBe(0);
  });
  it("on-target percentage dominates the score", () => {
    const a = scoreTrack({ onTargetPct: 80, longestHoldS: 5, smoothness: 0 });
    const b = scoreTrack({ onTargetPct: 40, longestHoldS: 5, smoothness: 1 });
    expect(a).toBeGreaterThan(b);
  });
  it("values above 100% are clamped", () => {
    expect(scoreTrack({ onTargetPct: 150, longestHoldS: 30, smoothness: 2 })).toBe(333);
  });
});

describe("composite and grades", () => {
  it("composite sums the three trials", () => {
    expect(composite(200, 210, 220)).toBe(630);
  });
  it("composite caps at 999", () => {
    expect(composite(333, 333, 333)).toBe(999);
  });
  it("grade boundaries", () => {
    expect(gradeFromFraction(0.9)).toBe("S");
    expect(gradeFromFraction(0.899)).toBe("A");
    expect(gradeFromFraction(0.75)).toBe("A");
    expect(gradeFromFraction(0.6)).toBe("B");
    expect(gradeFromFraction(0.45)).toBe("C");
    expect(gradeFromFraction(0.449)).toBe("D");
    expect(gradeFromFraction(0)).toBe("D");
    expect(gradeFromFraction(1)).toBe("S");
  });
  it("gradeForScore maps 333-scale scores", () => {
    expect(gradeForScore(333)).toBe("S");
    expect(gradeForScore(0)).toBe("D");
  });
});

describe("titles and verdicts", () => {
  it("balanced profile gets Balanced", () => {
    expect(titleFor(200, 210, 190)).toBe("Balanced");
  });
  it("dominant flick gets Flick Specialist", () => {
    expect(titleFor(320, 150, 140)).toBe("Flick Specialist");
  });
  it("dominant react gets Lightning Reflexes", () => {
    expect(titleFor(150, 320, 140)).toBe("Lightning Reflexes");
  });
  it("dominant track gets Track Star", () => {
    expect(titleFor(150, 140, 320)).toBe("Track Star");
  });
  it("weakest verdict names the weakest skill", () => {
    expect(weakestVerdict(300, 290, 100)).toContain("TRACK");
    expect(weakestVerdict(100, 290, 300)).toContain("FLICK");
  });
  it("tied profile says tied", () => {
    expect(weakestVerdict(200, 200, 200)).toContain("tied");
  });
});

describe("median", () => {
  it("empty array is 0", () => expect(median([])).toBe(0));
  it("odd length picks the middle", () => expect(median([300, 100, 200])).toBe(200));
  it("even length averages the middle pair", () => expect(median([100, 200, 300, 400])).toBe(250));
  it("does not mutate the input", () => {
    const v = [300, 100, 200];
    median(v);
    expect(v).toEqual([300, 100, 200]);
  });
});
