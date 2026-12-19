// Seeded daily course + champion pace race: pure functions, no DOM.
//
// Fair course: every booth session on the same local calendar day resets its
// course RNGs from that day's date string, so every player faces the same
// sequence of FLICK spawn positions and the same REACT hold durations,
// positions and decoy rolls. FLICK and REACT use separate streams (seeded
// "YYYY-MM-DD:FLICK" / "YYYY-MM-DD:REACT") so how many targets a player hits
// in FLICK can never shift the REACT course they get. Practice sessions use a
// random seed instead, so practice never reveals the ranked course.
//
// Champion pace: during a booth session the live composite estimate is
// sampled about 4 times per second against elapsed trial seconds (0-90,
// nominal trial clock). If the saved score ranks #1, those samples become
// the champion pace later players race against live.
//
// Champion ghost cursor: the same booth session also records the cursor
// position about 10 times per second, normalized to fractions of the
// playfield so it replays correctly on any screen size. A saved #1 stores
// the ghost alongside the pace, and later players racing that champion see
// a translucent ghost ring retracing the champion's cursor. Practice
// sessions never record pace or ghost.

export type Rng = () => number;

// mulberry32: small, fast, deterministic 32-bit PRNG. Returns floats in
// [0, 1). Same seed always produces the same sequence.
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a hash of a date string (optionally suffixed per trial) to a uint32
// seed. Deterministic across machines and sessions; different dates (or
// trial suffixes) produce unrelated seeds.
export function seedFromDateString(dateString: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < dateString.length; i++) {
    h ^= dateString.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Final avalanche so nearby dates do not produce nearby streams.
  h ^= h >>> 16;
  h = Math.imul(h, 0x21f0aaad);
  h ^= h >>> 15;
  return h >>> 0;
}

// ---------- Champion pace ----------

export interface PaceSample {
  // Elapsed trial seconds on the nominal 0-90 trial clock
  // (FLICK 0-30, REACT 30-60, TRACK 60-90).
  t: number;
  // Live composite estimate at that moment (0-999).
  score: number;
}

export interface GhostSample {
  // Elapsed trial seconds on the nominal 0-90 trial clock.
  t: number;
  // Cursor position as a fraction of the playfield width / height (0-1),
  // so the ghost replays at the same relative spot on any screen size.
  x: number;
  y: number;
}

export interface ChampionPace {
  date: string; // local calendar day the pace was set, YYYY-MM-DD
  initials: string;
  composite: number;
  samples: PaceSample[];
  // Champion ghost cursor samples. Optional so paces saved before the
  // ghost existed still load and race as pace only.
  ghost?: GhostSample[];
}

// The champion's estimated score at elapsed trial time `t`, linearly
// interpolated between the surrounding samples. Before the first sample the
// first score is used, after the last sample the last score (so the delta
// stays meaningful through the final seconds). Returns null when there are
// no samples to race.
export function paceAt(samples: PaceSample[], t: number): number | null {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return sorted[0].score;
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return last.score;
  for (let i = 1; i < sorted.length; i++) {
    const hi = sorted[i];
    if (t <= hi.t) {
      const lo = sorted[i - 1];
      if (hi.t === lo.t) return hi.score;
      const frac = (t - lo.t) / (hi.t - lo.t);
      return lo.score + (hi.score - lo.score) * frac;
    }
  }
  return last.score;
}

// Signed live delta: positive means the current player is ahead of the
// champion's pace at the same elapsed trial time. Rounded to whole points
// for display. Null when there is no champion pace to race.
export function paceDelta(samples: PaceSample[], t: number, liveScore: number): number | null {
  const champion = paceAt(samples, t);
  if (champion === null) return null;
  return Math.round(liveScore - champion);
}

// Chip / strip label, e.g. "+24 vs AAA", "-11 vs AAA", "EVEN vs AAA".
export function formatPaceDelta(delta: number, initials: string): string {
  if (delta === 0) return `EVEN vs ${initials}`;
  return `${delta > 0 ? "+" : "-"}${Math.abs(delta)} vs ${initials}`;
}

// ---------- Champion ghost cursor ----------

// The champion cursor position (playfield fractions) at elapsed trial time
// `t`, linearly interpolated between the surrounding ghost samples. Before
// the first sample the first position is used, after the last sample the
// last position. Returns null when there is no ghost to show.
export function ghostAt(samples: GhostSample[], t: number): { x: number; y: number } | null {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return { x: sorted[0].x, y: sorted[0].y };
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  for (let i = 1; i < sorted.length; i++) {
    const hi = sorted[i];
    if (t <= hi.t) {
      const lo = sorted[i - 1];
      if (hi.t === lo.t) return { x: hi.x, y: hi.y };
      const frac = (t - lo.t) / (hi.t - lo.t);
      return { x: lo.x + (hi.x - lo.x) * frac, y: lo.y + (hi.y - lo.y) * frac };
    }
  }
  return { x: last.x, y: last.y };
}
