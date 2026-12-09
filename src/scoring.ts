
// Shared scoring module: every trial score, grade and the composite live here.
// Used by the game, the results screen and (Phase 2) the leaderboard display,
// which recomputes the composite from per-trial metrics to verify an entry.

export type Grade = "S" | "A" | "B" | "C" | "D";
export const GRADE_ORDER: Grade[] = ["S", "A", "B", "C", "D"];

export function gradeFromFraction(f: number): Grade {
  if (f >= 0.9) return "S";
  if (f >= 0.75) return "A";
  if (f >= 0.6) return "B";
  if (f >= 0.45) return "C";
  return "D";
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export interface FlickMetrics { hits: number; shots: number; avgTimeToHitMs: number; bestStreak: number; }
export interface ReactMetrics { medianMs: number; bestMs: number; faults: number; rounds: number; }
export interface TrackMetrics { onTargetPct: number; longestHoldS: number; smoothness: number; }

export function scoreFlick(m: FlickMetrics): number {
  const hitPart = clamp01(m.hits / 20) * 0.5;
  const acc = m.shots > 0 ? m.hits / m.shots : 0;
  const accPart = acc * 0.3;
  const speedPart = m.hits > 0 ? clamp01((650 - m.avgTimeToHitMs) / 400) * 0.2 : 0;
  return Math.round((hitPart + accPart + speedPart) * 333);
}
export function scoreReact(m: ReactMetrics): number {
  if (m.rounds === 0) return 0;
  // Tuned in Phase 3 (see README "Scoring"): the original 450 ms zero point
  // graded a normal 340 ms median as D while the same player earned B on
  // FLICK. 480 ms = 0, 190 ms = full keeps an elite ~195 ms median at S
  // without maxing it out.
  const speedPart = clamp01((480 - m.medianMs) / 290) * 0.93;
  const faultPenalty = m.faults * 0.07;
  return Math.round(clamp01(speedPart - faultPenalty + 0.07) * 333);
}
export function scoreTrack(m: TrackMetrics): number {
  const onPart = clamp01(m.onTargetPct / 100) * 0.8;
  const smoothPart = clamp01(m.smoothness) * 0.2;
  return Math.round((onPart + smoothPart) * 333);
}
export function composite(flick: number, react: number, track: number): number {
  return Math.min(999, flick + react + track);
}
export function gradeForScore(score0to333: number): Grade {
  return gradeFromFraction(score0to333 / 333);
}
export function titleFor(flick: number, react: number, track: number): string {
  const scores = [flick, react, track];
  const max = Math.max(...scores), min = Math.min(...scores);
  if (max - min <= 40) return "Balanced";
  if (max === flick) return "Flick Specialist";
  if (max === react) return "Lightning Reflexes";
  return "Track Star";
}
export function weakestVerdict(flick: number, react: number, track: number): string {
  const entries: Array<[string, number]> = [["FLICK", flick], ["REACT", react], ["TRACK", track]];
  const sorted = [...entries].sort((a, b) => a[1] - b[1]);
  const [weakName, weakScore] = sorted[0];
  const [, bestScore] = sorted[2];
  const gap = GRADE_ORDER.indexOf(gradeForScore(weakScore)) - GRADE_ORDER.indexOf(gradeForScore(bestScore));
  const gapText = weakScore === bestScore ? "tied with your best skill" : gap <= 0 ? "is your lowest score" : `lags your best skill by ${gap} grade${gap > 1 ? "s" : ""}`;
  return `Your ${weakName} ${gapText} — run it back.`;
}
export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
