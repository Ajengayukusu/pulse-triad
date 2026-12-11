// Pure session flow: the state machine transitions and the practice-mode
// persistence rule, extracted from main.ts so they are unit-testable without
// a DOM. main.ts owns rendering and timers; this module owns "what happens
// next" and "may this session write anything".

export type State =
  | "ATTRACT" | "COUNTDOWN" | "FLICK" | "INTER_FLICK"
  | "REACT" | "INTER_REACT" | "TRACK" | "RESULTS" | "PRACTICE_RESULTS";
export type TrialName = "FLICK" | "REACT" | "TRACK";
export type SessionMode = "booth" | "practice";

export const TRIAL_ORDER: TrialName[] = ["FLICK", "REACT", "TRACK"];

// States in which the adjusted clock is running a timed segment and pause
// is allowed.
export const TIMED_STATES: State[] = [
  "COUNTDOWN", "FLICK", "INTER_FLICK", "REACT", "INTER_REACT", "TRACK",
];
export function isTimedState(s: State): boolean {
  return TIMED_STATES.includes(s);
}

// Where the machine goes when a trial's timer expires.
// Booth mode walks the full triad; practice mode runs exactly one trial and
// lands on its own results screen. Non-trial states are returned unchanged.
export function nextAfterTrial(state: State, mode: SessionMode): State {
  if (mode === "practice") {
    return TRIAL_ORDER.includes(state as TrialName) ? "PRACTICE_RESULTS" : state;
  }
  switch (state) {
    case "FLICK": return "INTER_FLICK";
    case "REACT": return "INTER_REACT";
    case "TRACK": return "RESULTS";
    default: return state;
  }
}

// Interstitials advance to the next trial; countdown enters the first trial
// (or the chosen practice trial).
export function nextAfterInterstitial(state: State): State {
  switch (state) {
    case "INTER_FLICK": return "REACT";
    case "INTER_REACT": return "TRACK";
    default: return state;
  }
}
export function trialAfterCountdown(mode: SessionMode, practiceTrial: TrialName): TrialName {
  return mode === "practice" ? practiceTrial : "FLICK";
}

// The practice contract: a practice session writes NOTHING persistent — no
// leaderboard entry, no personal best, no operator counters. Every write
// path in main.ts checks this first.
export function persistsScores(mode: SessionMode): boolean {
  return mode === "booth";
}

// A full booth session is exactly the three trials in order; used by QA to
// assert the loop shape.
export function boothTrialSequence(): TrialName[] {
  return [...TRIAL_ORDER];
}
