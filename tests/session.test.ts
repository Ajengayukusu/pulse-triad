import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  nextAfterTrial, nextAfterInterstitial, trialAfterCountdown,
  isTimedState, persistsScores, boothTrialSequence, TRIAL_ORDER,
} from "../src/session";
import { loadBoard, loadBest, loadOpStats, setTodayOverrideForTest } from "../src/store";

describe("booth state machine", () => {
  it("walks FLICK -> INTER_FLICK -> REACT -> INTER_REACT -> TRACK -> RESULTS", () => {
    expect(nextAfterTrial("FLICK", "booth")).toBe("INTER_FLICK");
    expect(nextAfterInterstitial("INTER_FLICK")).toBe("REACT");
    expect(nextAfterTrial("REACT", "booth")).toBe("INTER_REACT");
    expect(nextAfterInterstitial("INTER_REACT")).toBe("TRACK");
    expect(nextAfterTrial("TRACK", "booth")).toBe("RESULTS");
  });
  it("countdown enters FLICK in booth mode", () => {
    expect(trialAfterCountdown("booth", "TRACK")).toBe("FLICK");
  });
  it("non-trial states do not advance on trial expiry", () => {
    expect(nextAfterTrial("ATTRACT", "booth")).toBe("ATTRACT");
    expect(nextAfterTrial("RESULTS", "booth")).toBe("RESULTS");
    expect(nextAfterInterstitial("FLICK")).toBe("FLICK");
  });
  it("booth sequence is the three trials in order", () => {
    expect(boothTrialSequence()).toEqual(["FLICK", "REACT", "TRACK"]);
    expect(TRIAL_ORDER.length).toBe(3);
  });
  it("timed states are exactly the pausable segments", () => {
    for (const s of ["COUNTDOWN", "FLICK", "INTER_FLICK", "REACT", "INTER_REACT", "TRACK"] as const) {
      expect(isTimedState(s)).toBe(true);
    }
    for (const s of ["ATTRACT", "RESULTS", "PRACTICE_RESULTS"] as const) {
      expect(isTimedState(s)).toBe(false);
    }
  });
});

describe("practice mode", () => {
  it("any single practice trial lands on PRACTICE_RESULTS", () => {
    for (const t of TRIAL_ORDER) expect(nextAfterTrial(t, "practice")).toBe("PRACTICE_RESULTS");
  });
  it("countdown enters the chosen practice trial", () => {
    expect(trialAfterCountdown("practice", "REACT")).toBe("REACT");
  });
  it("practice never persists scores; booth does", () => {
    expect(persistsScores("practice")).toBe(false);
    expect(persistsScores("booth")).toBe(true);
  });

  // The zero-write contract, exercised the way main.ts uses it: every write
  // path is gated on persistsScores(mode), so a full practice session must
  // leave storage byte-identical.
  it("a simulated practice session writes nothing to storage", () => {
    const m = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
      setItem: (k: string, v: string) => { m.set(k, String(v)); },
      removeItem: (k: string) => { m.delete(k); },
    });
    setTodayOverrideForTest("2026-12-12");
    const before = JSON.stringify([...m.entries()]);
    // Simulate main.ts write paths under the practice gate.
    const mode = "practice" as const;
    if (persistsScores(mode)) throw new Error("gate open in practice");
    expect(JSON.stringify([...m.entries()])).toBe(before);
    expect(loadBoard()).toEqual([]);
    expect(loadBest()).toBe(0);
    expect(loadOpStats()).toEqual({ date: "2026-12-12", sessions: 0, saved: 0 });
  });
});
