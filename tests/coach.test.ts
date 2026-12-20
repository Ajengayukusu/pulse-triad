import { describe, it, expect } from "vitest";
import {
  coachAdvice, emptyRunEvents, formatTrialClock,
  MAX_DROPOUT_RECOVERY_MS, type CoachInput, type RunEvents,
} from "../src/coach";
import { scoreFlick, scoreReact, scoreTrack, composite } from "../src/scoring";

// A mid-pack run: FLICK 12/18, REACT 340 ms with 1 fault, TRACK 50% on.
function baseInput(events: Partial<RunEvents> = {}): CoachInput {
  return {
    flick: { hits: 12, shots: 18, avgTimeToHitMs: 500, bestStreak: 4 },
    react: { medianMs: 340, bestMs: 300, faults: 1, rounds: 11 },
    track: { onTargetPct: 50, longestHoldS: 4, smoothness: 0.2 },
    trackTotalMs: 30000,
    events: { ...emptyRunEvents(), ...events },
  };
}
function baseComposite(input: CoachInput): number {
  return composite(scoreFlick(input.flick), scoreReact(input.react), scoreTrack(input.track));
}

describe("counterfactual coach: candidate search", () => {
  it("no recorded moments means no advice (weakest verdict stands alone)", () => {
    expect(coachAdvice(baseInput())).toBeNull();
  });

  it("a missed FLICK shot converts in place and is rescored by scoreFlick", () => {
    const input = baseInput({ flickMisses: [{ kind: "missed-shot", atMs: 7000 }] });
    const advice = coachAdvice(input)!;
    const expectedFlick = scoreFlick({ hits: 13, shots: 18, avgTimeToHitMs: 500, bestStreak: 4 });
    const expectedDelta =
      composite(expectedFlick, scoreReact(input.react), scoreTrack(input.track)) - baseComposite(input);
    expect(advice.kind).toBe("flick-hit");
    expect(advice.delta).toBe(expectedDelta);
    expect(advice.delta).toBeGreaterThanOrEqual(5);
    expect(advice.newComposite).toBe(advice.baseComposite + advice.delta);
    expect(advice.text).toContain("ONE CHANGE: hit that one FLICK target at 0:07");
    expect(advice.text).toContain(`you score +${advice.delta}`);
  });

  it("an expired target adds a shot, so it is worth less than a converted miss", () => {
    const missed = coachAdvice(baseInput({ flickMisses: [{ kind: "missed-shot", atMs: 7000 }] }))!;
    const expired = coachAdvice(baseInput({ flickMisses: [{ kind: "expired", atMs: 7000 }] }))!;
    expect(expired.kind).toBe("flick-hit");
    expect(expired.delta).toBeLessThan(missed.delta);
    expect(expired.text).toContain("hit the FLICK target that expired at 0:07");
  });

  it("a target still standing at the buzzer is coachable", () => {
    const advice = coachAdvice(baseInput({ flickMisses: [{ kind: "unhit-at-end", atMs: 29800 }] }))!;
    expect(advice.text).toContain("before time ran out");
  });

  it("removing one REACT fault is rescored by scoreReact", () => {
    const input = baseInput({ reactFaults: [{ kind: "decoy", atMs: 12000 }] });
    const advice = coachAdvice(input)!;
    const expectedDelta = scoreReact({ ...input.react, faults: 0 }) - scoreReact(input.react);
    expect(advice.kind).toBe("react-fault");
    expect(advice.delta).toBe(expectedDelta);
    expect(advice.text).toContain("ignore that one decoy at 0:12");
  });

  it("early and too-fast faults get their own wording", () => {
    const early = coachAdvice(baseInput({ reactFaults: [{ kind: "early", atMs: 3000 }] }))!;
    expect(early.text).toContain("wait out that one early click at 0:03");
    const fast = coachAdvice(baseInput({ reactFaults: [{ kind: "too-fast", atMs: 3000 }] }))!;
    expect(fast.text).toContain("hold that one too-fast click at 0:03");
  });

  it("a recovered TRACK dropout converts duration to on-target points", () => {
    const input = baseInput({ trackDropouts: [{ startMs: 9000, durationMs: 2000 }] });
    const advice = coachAdvice(input)!;
    const expectedTrack = scoreTrack({ ...input.track, onTargetPct: 50 + (2000 / 30000) * 100 });
    expect(advice.kind).toBe("track-dropout");
    expect(advice.delta).toBe(expectedTrack - scoreTrack(input.track));
    expect(advice.text).toContain("stay on the orb through that one dropout at 0:09 (2s)");
  });

  it("dropout recovery is bounded: a 12 s loss counts as one moment, not half the trial", () => {
    const long = coachAdvice(baseInput({ trackDropouts: [{ startMs: 2000, durationMs: 12000 }] }))!;
    const capped = coachAdvice(baseInput({
      trackDropouts: [{ startMs: 2000, durationMs: MAX_DROPOUT_RECOVERY_MS }],
    }))!;
    expect(long.delta).toBe(capped.delta);
    expect(long.text).toContain("(2.5s)");
  });

  it("sub-noise dropouts are ignored", () => {
    expect(coachAdvice(baseInput({ trackDropouts: [{ startMs: 9000, durationMs: 200 }] }))).toBeNull();
  });

  it("a tiny dropout worth under the meaningful threshold yields no advice", () => {
    // 300 ms of 30 s is 1 on-target point: about +3 composite, under the bar.
    expect(coachAdvice(baseInput({ trackDropouts: [{ startMs: 9000, durationMs: 300 }] }))).toBeNull();
  });

  it("the largest delta wins across all three trials", () => {
    const advice = coachAdvice(baseInput({
      flickMisses: [{ kind: "missed-shot", atMs: 7000 }],
      reactFaults: [{ kind: "decoy", atMs: 12000 }],
      trackDropouts: [{ startMs: 9000, durationMs: 1000 }],
    }))!;
    // Fault removal (~+23) beats one flick hit (~+14) and 1 s of track (~+9).
    expect(advice.kind).toBe("react-fault");
  });

  it("ties break to the earliest moment, deterministically", () => {
    const input = baseInput({
      reactFaults: [
        { kind: "decoy", atMs: 15000 },
        { kind: "early", atMs: 4000 },
      ],
    });
    input.react = { ...input.react, faults: 2 };
    const first = coachAdvice(input)!;
    const second = coachAdvice(input)!;
    expect(first.atMs).toBe(4000);
    expect(second).toEqual(first);
  });

  it("a player who hit nothing still gets a bounded, honest flick delta", () => {
    const input = baseInput({ flickMisses: [{ kind: "expired", atMs: 4000 }] });
    input.flick = { hits: 0, shots: 0, avgTimeToHitMs: 0, bestStreak: 0 };
    const advice = coachAdvice(input)!;
    // Assumed hit at the 600 ms fallback, one shot taken.
    const expected = scoreFlick({ hits: 1, shots: 1, avgTimeToHitMs: 600, bestStreak: 0 });
    expect(advice.delta).toBe(expected - 0);
  });

  it("the 999 composite cap bounds the delta near a perfect run", () => {
    const input: CoachInput = {
      flick: { hits: 20, shots: 20, avgTimeToHitMs: 250, bestStreak: 20 },
      react: { medianMs: 190, bestMs: 170, faults: 1, rounds: 13 },
      track: { onTargetPct: 100, longestHoldS: 30, smoothness: 1 },
      trackTotalMs: 30000,
      events: { ...emptyRunEvents(), reactFaults: [{ kind: "early", atMs: 5000 }] },
    };
    const advice = coachAdvice(input)!;
    expect(advice.newComposite).toBeLessThanOrEqual(999);
    expect(advice.delta).toBe(advice.newComposite - advice.baseComposite);
  });

  it("fault events without recorded faults cannot invent points", () => {
    const input = baseInput({ reactFaults: [{ kind: "decoy", atMs: 1000 }] });
    input.react = { ...input.react, faults: 0 };
    expect(coachAdvice(input)).toBeNull();
  });
});

describe("counterfactual coach: outcome wording", () => {
  const events: Partial<RunEvents> = { reactFaults: [{ kind: "decoy", atMs: 12000 }] };

  it("beating today's champion is called out with the margin", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = { champion: { initials: "AAA", composite: plain.newComposite - 12 } };
    const advice = coachAdvice(input)!;
    expect(advice.text).toContain("beating today's champion by 12");
  });

  it("closing on the champion without passing them is stated honestly", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = { champion: { initials: "AAA", composite: plain.newComposite + 30 } };
    expect(coachAdvice(input)!.text).toContain("closing to within 30 of today's champion");
  });

  it("drawing level with the champion is its own case", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = { champion: { initials: "AAA", composite: plain.newComposite } };
    expect(coachAdvice(input)!.text).toContain("drawing level with today's champion");
  });

  it("yesterday's champion is labelled as yesterday's", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = { champion: { initials: "AAA", composite: plain.newComposite - 5, isYesterday: true } };
    expect(coachAdvice(input)!.text).toContain("beating yesterday's champion by 5");
  });

  it("already champion: advice aims at the personal best, never at yourself", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = {
      champion: { initials: "YOU", composite: plain.baseComposite },
      alreadyChampion: true,
      personalBest: plain.newComposite - 3,
    };
    const text = coachAdvice(input)!.text;
    expect(text).toContain("beating your personal best by 3");
    expect(text).not.toContain("champion");
  });

  it("no champion: one change from a personal best", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = { champion: null, personalBest: plain.newComposite + 9 };
    expect(coachAdvice(input)!.text).toContain("closing to within 9 of your personal best");
  });

  it("a fresh personal best is stretched, not re-beaten", () => {
    const plain = coachAdvice(baseInput(events))!;
    const input = baseInput(events);
    input.context = { champion: null, personalBest: plain.baseComposite - 40 };
    expect(coachAdvice(input)!.text).toContain("stretching the personal best you just set");
  });

  it("no champion and no best: the line is plain and makes no claim", () => {
    const advice = coachAdvice(baseInput(events))!;
    expect(advice.text).toMatch(/^ONE CHANGE: .+ and you score \+\d+\.$/);
  });
});

describe("formatTrialClock", () => {
  it("formats trial elapsed time as m:ss", () => {
    expect(formatTrialClock(0)).toBe("0:00");
    expect(formatTrialClock(7000)).toBe("0:07");
    expect(formatTrialClock(29800)).toBe("0:30");
    expect(formatTrialClock(65000)).toBe("1:05");
  });
});

describe("counterfactual coach: dropout bound on short measured trials", () => {
  it("recovery never exceeds a tenth of the measured trial", () => {
    const input = baseInput({ trackDropouts: [{ startMs: 1000, durationMs: 1300 }] });
    input.trackTotalMs = 3000; // debug-length trial
    const advice = coachAdvice(input)!;
    const expectedTrack = scoreTrack({ ...input.track, onTargetPct: 50 + 10 });
    expect(advice.kind).toBe("track-dropout");
    expect(advice.delta).toBe(expectedTrack - scoreTrack(input.track));
    expect(advice.text).toContain("(0.3s)");
  });
});
