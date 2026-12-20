// Counterfactual coach: "ONE CHANGE" (pure logic, no DOM).
//
// During a booth run the game records the concrete moments that cost
// points: FLICK targets that were missed, expired unhit, or still standing
// at the buzzer; REACT fault clicks (early, decoy, too-fast); and TRACK
// dropout segments (off the orb after having held it). On the results
// screen this module runs a bounded, deterministic search over single
// changes to that recorded run:
//
//   - one missed FLICK target becomes a hit,
//   - one REACT fault is removed,
//   - one TRACK dropout is recovered (bounded: at most
//     MAX_DROPOUT_RECOVERY_MS of one segment, so "one change" stays one
//     moment, not half the trial).
//
// Every candidate is rescored with the real scoring functions from
// scoring.ts (no duplicated formulas), and the largest composite delta
// wins. Ties break deterministically (larger delta, then trial order
// FLICK, REACT, TRACK, then earliest moment), so the same run always
// produces the same advice.
//
// Honest model limits (also stated in the README): this is a scoring-model
// counterfactual. It holds every other metric fixed; in a real rerun,
// hitting a target earlier would shift later spawns. A converted FLICK hit
// is assumed to land at the player's own average time-to-hit (600 ms if
// they hit nothing), a missed shot converts in place (same shot count),
// an expired/standing target adds one shot, and a recovered dropout keeps
// the measured smoothness unchanged.

import {
  scoreFlick, scoreReact, scoreTrack, composite,
  type FlickMetrics, type ReactMetrics, type TrackMetrics,
} from "./scoring";

export type FlickMissKind = "missed-shot" | "expired" | "unhit-at-end";
export type ReactFaultKind = "early" | "decoy" | "too-fast";

export interface FlickMissEvent {
  kind: FlickMissKind;
  // Milliseconds into the FLICK trial when the moment happened.
  atMs: number;
}
export interface ReactFaultEvent {
  kind: ReactFaultKind;
  atMs: number;
}
export interface TrackDropoutEvent {
  // Milliseconds into the TRACK trial when the cursor left the orb.
  startMs: number;
  durationMs: number;
}
export interface RunEvents {
  flickMisses: FlickMissEvent[];
  reactFaults: ReactFaultEvent[];
  trackDropouts: TrackDropoutEvent[];
}
export function emptyRunEvents(): RunEvents {
  return { flickMisses: [], reactFaults: [], trackDropouts: [] };
}

export interface CoachContext {
  // The champion pace raced this session, if any.
  champion?: { initials: string; composite: number; isYesterday?: boolean } | null;
  // Personal best from before this run (0 = none yet).
  personalBest?: number;
  // True once this run has been saved at #1: the player IS the champion,
  // so the advice must not talk about beating themselves.
  alreadyChampion?: boolean;
}

export interface CoachInput {
  flick: FlickMetrics;
  react: ReactMetrics;
  track: TrackMetrics;
  // Total measured TRACK time, needed to convert a recovered dropout into
  // on-target percentage points.
  trackTotalMs: number;
  events: RunEvents;
  context?: CoachContext;
}

export type CoachKind = "flick-hit" | "react-fault" | "track-dropout";

export interface CoachAdvice {
  kind: CoachKind;
  // Composite points the single change would have added.
  delta: number;
  baseComposite: number;
  newComposite: number;
  // When the moment happened, ms into its trial.
  atMs: number;
  // Full results-screen line, e.g.
  // "ONE CHANGE: hit that one FLICK target at 0:07 and you score +38,
  //  beating today's champion by 12."
  text: string;
}

// Below this many points a "one change" is noise, not coaching: the
// results screen shows the weakest-skill verdict alone.
export const MIN_MEANINGFUL_DELTA = 5;
// One recovered dropout counts at most this much of its segment, and at
// most this fraction of the measured trial, so one change stays one
// moment even if the measured trial time is short.
export const MAX_DROPOUT_RECOVERY_MS = 2500;
export const MAX_DROPOUT_FRACTION = 0.1;
// Dropouts shorter than this are cursor noise, not a coachable moment.
export const MIN_DROPOUT_MS = 250;
// Assumed time-to-hit for a converted FLICK target when the player hit
// nothing all trial (no personal average to borrow).
export const FALLBACK_HIT_TIME_MS = 600;

export function formatTrialClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

interface Candidate {
  kind: CoachKind;
  atMs: number;
  flick: number;
  react: number;
  track: number;
  action: string;
}

const KIND_ORDER: Record<CoachKind, number> = {
  "flick-hit": 0,
  "react-fault": 1,
  "track-dropout": 2,
};

function flickCandidates(input: CoachInput, base: { react: number; track: number }): Candidate[] {
  const m = input.flick;
  const assumedHitMs = m.hits > 0 && m.avgTimeToHitMs > 0 ? m.avgTimeToHitMs : FALLBACK_HIT_TIME_MS;
  const newAvg = (m.avgTimeToHitMs * m.hits + assumedHitMs) / (m.hits + 1);
  return input.events.flickMisses.map((event) => {
    // A missed shot converts in place; an expired or still-standing target
    // would have taken one more shot to hit.
    const shots = event.kind === "missed-shot" ? Math.max(m.shots, m.hits + 1) : m.shots + 1;
    const flick = scoreFlick({ ...m, hits: m.hits + 1, shots, avgTimeToHitMs: newAvg });
    const action = event.kind === "expired"
      ? `hit the FLICK target that expired at ${formatTrialClock(event.atMs)}`
      : event.kind === "unhit-at-end"
        ? `hit that last FLICK target before time ran out`
        : `hit that one FLICK target at ${formatTrialClock(event.atMs)}`;
    return { kind: "flick-hit" as const, atMs: event.atMs, flick, react: base.react, track: base.track, action };
  });
}

function reactCandidates(input: CoachInput, base: { flick: number; track: number }): Candidate[] {
  if (input.react.faults <= 0) return [];
  const react = scoreReact({ ...input.react, faults: input.react.faults - 1 });
  return input.events.reactFaults.map((event) => {
    const action = event.kind === "decoy"
      ? `ignore that one decoy at ${formatTrialClock(event.atMs)}`
      : event.kind === "too-fast"
        ? `hold that one too-fast click at ${formatTrialClock(event.atMs)}`
        : `wait out that one early click at ${formatTrialClock(event.atMs)}`;
    return { kind: "react-fault" as const, atMs: event.atMs, flick: base.flick, react, track: base.track, action };
  });
}

function trackCandidates(input: CoachInput, base: { flick: number; react: number }): Candidate[] {
  if (input.trackTotalMs <= 0) return [];
  return input.events.trackDropouts
    .filter((d) => d.durationMs >= MIN_DROPOUT_MS)
    .map((d) => {
      const recoveredMs = Math.min(d.durationMs, MAX_DROPOUT_RECOVERY_MS, input.trackTotalMs * MAX_DROPOUT_FRACTION);
      const onTargetPct = Math.min(
        100,
        input.track.onTargetPct + (recoveredMs / input.trackTotalMs) * 100,
      );
      const track = scoreTrack({ ...input.track, onTargetPct });
      const seconds = (recoveredMs / 1000).toFixed(1).replace(/\.0$/, "");
      const action = `stay on the orb through that one dropout at ${formatTrialClock(d.startMs)} (${seconds}s)`;
      return { kind: "track-dropout" as const, atMs: d.startMs, flick: base.flick, react: base.react, track, action };
    });
}

function outcomeSuffix(
  baseComposite: number, newComposite: number, context: CoachContext,
): string {
  const champion = context.alreadyChampion ? null : context.champion ?? null;
  if (champion && baseComposite <= champion.composite) {
    const who = champion.isYesterday ? "yesterday's champion" : "today's champion";
    if (newComposite > champion.composite) {
      return `, beating ${who} by ${newComposite - champion.composite}`;
    }
    if (newComposite === champion.composite) return `, drawing level with ${who}`;
    return `, closing to within ${champion.composite - newComposite} of ${who}`;
  }
  const best = context.personalBest ?? 0;
  if (best > baseComposite) {
    if (newComposite > best) return `, beating your personal best by ${newComposite - best}`;
    if (newComposite === best) return `, matching your personal best`;
    return `, closing to within ${best - newComposite} of your personal best`;
  }
  if (context.alreadyChampion) return `, stretching your lead at the top of today's board`;
  if (best > 0) return `, stretching the personal best you just set`;
  if (champion) return `, stretching your lead over ${champion.isYesterday ? "yesterday's champion" : "today's champion"}`;
  return ``;
}

// The single highest-value change from this run, or null when no recorded
// moment is worth at least MIN_MEANINGFUL_DELTA points.
export function coachAdvice(input: CoachInput): CoachAdvice | null {
  const baseScores = {
    flick: scoreFlick(input.flick),
    react: scoreReact(input.react),
    track: scoreTrack(input.track),
  };
  const baseComposite = composite(baseScores.flick, baseScores.react, baseScores.track);
  const candidates = [
    ...flickCandidates(input, baseScores),
    ...reactCandidates(input, baseScores),
    ...trackCandidates(input, baseScores),
  ]
    .map((c) => ({ ...c, newComposite: composite(c.flick, c.react, c.track) }))
    .map((c) => ({ ...c, delta: c.newComposite - baseComposite }))
    .filter((c) => c.delta >= MIN_MEANINGFUL_DELTA)
    .sort((a, b) =>
      b.delta - a.delta ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.atMs - b.atMs);
  const best = candidates[0];
  if (!best) return null;
  const suffix = outcomeSuffix(baseComposite, best.newComposite, input.context ?? {});
  return {
    kind: best.kind,
    delta: best.delta,
    baseComposite,
    newComposite: best.newComposite,
    atMs: best.atMs,
    text: `ONE CHANGE: ${best.action} and you score +${best.delta}${suffix}.`,
  };
}
