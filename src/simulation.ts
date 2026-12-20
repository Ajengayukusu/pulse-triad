// Scoring calibration simulation (pure, deterministic).
//
// Synthetic player profiles are sampled as per-trial metrics and pushed
// through the real scoring functions, to check the composite separates
// play styles the way it claims to: button-mashing and random clicking
// must land near zero, a casual player in the middle, a pro near the top.
//
// Honest limits: these are metric-level profiles (hits/shots, median
// reaction, on-target share), not a physics simulation and not human
// playtest data. The profile parameters below are the whole assumption;
// the README methodology section prints them next to the results. The RNG
// is seeded, so the published table reproduces exactly from the test
// suite (tests/simulation.test.ts).

import { mulberry32, type Rng } from "./pace";
import {
  scoreFlick, scoreReact, scoreTrack, composite,
  type FlickMetrics, type ReactMetrics, type TrackMetrics,
} from "./scoring";

export type ProfileName = "masher" | "random" | "casual" | "pro";
export const PROFILE_NAMES: ProfileName[] = ["masher", "random", "casual", "pro"];

export interface ProfileSummary {
  profile: ProfileName;
  runs: number;
  flickMean: number;
  reactMean: number;
  trackMean: number;
  compositeMean: number;
  compositeMedian: number;
  compositeP10: number;
  compositeP90: number;
}

function range(rng: Rng, lo: number, hi: number): number {
  return lo + rng() * (hi - lo);
}
function intRange(rng: Rng, lo: number, hi: number): number {
  return Math.round(range(rng, lo, hi));
}
function binomial(rng: Rng, n: number, p: number): number {
  let hits = 0;
  for (let i = 0; i < n; i++) if (rng() < p) hits++;
  return hits;
}

interface SampledRun {
  flick: FlickMetrics;
  react: ReactMetrics;
  track: TrackMetrics;
}

// Profile assumptions, in one place so the README can quote them:
// - masher: clicks ~3x/second blindly. Random clicks hit a target about
//   2.5% of the time (target area vs arena), reactions are next-click
//   luck buried under dozens of faults, cursor jitters near centre.
// - random: clicks occasionally at random spots, slow reactions with
//   faults, cursor mostly parked.
// - casual: aimed shots at ~65% accuracy, ~345 ms median reaction,
//   tracks the orb about half the trial.
// - pro: fast accurate flicks, ~205 ms median reaction, tight tracking.
function sampleRun(profile: ProfileName, rng: Rng): SampledRun {
  switch (profile) {
    case "masher": {
      const shots = intRange(rng, 75, 105);
      const hits = binomial(rng, shots, 0.025);
      return {
        flick: { hits, shots, avgTimeToHitMs: hits ? range(rng, 1200, 2400) : 0, bestStreak: hits ? 1 : 0 },
        react: { medianMs: range(rng, 90, 160), bestMs: range(rng, 80, 120), faults: intRange(rng, 25, 45), rounds: intRange(rng, 6, 10) },
        track: { onTargetPct: range(rng, 3, 12), longestHoldS: range(rng, 0.2, 1), smoothness: range(rng, 0, 0.05) },
      };
    }
    case "random": {
      const shots = intRange(rng, 20, 40);
      const hits = binomial(rng, shots, 0.03);
      return {
        flick: { hits, shots, avgTimeToHitMs: hits ? range(rng, 900, 1800) : 0, bestStreak: hits ? 1 : 0 },
        react: { medianMs: range(rng, 520, 760), bestMs: range(rng, 400, 600), faults: intRange(rng, 4, 10), rounds: intRange(rng, 2, 6) },
        track: { onTargetPct: range(rng, 2, 10), longestHoldS: range(rng, 0.2, 1.5), smoothness: range(rng, 0, 0.08) },
      };
    }
    case "casual": {
      const shots = intRange(rng, 16, 22);
      const hits = Math.round(shots * range(rng, 0.58, 0.78));
      return {
        flick: { hits, shots, avgTimeToHitMs: range(rng, 460, 600), bestStreak: intRange(rng, 3, 6) },
        react: { medianMs: range(rng, 310, 380), bestMs: range(rng, 250, 320), faults: intRange(rng, 0, 2), rounds: intRange(rng, 10, 12) },
        track: { onTargetPct: range(rng, 38, 58), longestHoldS: range(rng, 2, 5), smoothness: range(rng, 0.08, 0.28) },
      };
    }
    case "pro": {
      const shots = intRange(rng, 24, 30);
      const hits = Math.round(shots * range(rng, 0.82, 0.95));
      return {
        flick: { hits, shots, avgTimeToHitMs: range(rng, 290, 380), bestStreak: intRange(rng, 8, 16) },
        react: { medianMs: range(rng, 185, 225), bestMs: range(rng, 150, 190), faults: rng() < 0.25 ? 1 : 0, rounds: intRange(rng, 12, 14) },
        track: { onTargetPct: range(rng, 68, 86), longestHoldS: range(rng, 6, 14), smoothness: range(rng, 0.32, 0.55) },
      };
    }
  }
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[idx];
}
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);

// Simulate every profile `runs` times from one seed. Deterministic: the
// same seed and run count always produce the same summaries.
export function simulateProfiles(seed: number, runs: number): ProfileSummary[] {
  return PROFILE_NAMES.map((profile, profileIndex) => {
    const rng = mulberry32((seed ^ (profileIndex * 0x9e3779b9)) >>> 0);
    const flickScores: number[] = [];
    const reactScores: number[] = [];
    const trackScores: number[] = [];
    const composites: number[] = [];
    for (let i = 0; i < runs; i++) {
      const run = sampleRun(profile, rng);
      const flick = scoreFlick(run.flick);
      const react = scoreReact(run.react);
      const track = scoreTrack(run.track);
      flickScores.push(flick);
      reactScores.push(react);
      trackScores.push(track);
      composites.push(composite(flick, react, track));
    }
    const sorted = [...composites].sort((a, b) => a - b);
    return {
      profile,
      runs,
      flickMean: mean(flickScores),
      reactMean: mean(reactScores),
      trackMean: mean(trackScores),
      compositeMean: mean(composites),
      compositeMedian: percentile(sorted, 0.5),
      compositeP10: percentile(sorted, 0.1),
      compositeP90: percentile(sorted, 0.9),
    };
  });
}

export const SIMULATION_SEED = 20261220;
export const SIMULATION_RUNS = 2000;
