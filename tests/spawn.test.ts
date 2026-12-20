import { describe, it, expect } from "vitest";
import {
  placeTargetInArena, circleClearsHud, circleIntersectsRect,
  flickTargetExpired, FLICK_TARGET_TTL_MS, type HudRect,
} from "../src/spawn";
import { mulberry32, seedFromDateString } from "../src/pace";

// HUD geometry mirroring src/style.css: a 60 px full-width top rail and
// the profile chip rail (right side on desktop, bottom row on mobile).
function hudFor(width: number, height: number): HudRect[] {
  const rail: HudRect = { x: 0, y: 0, width, height: 60 };
  const profile: HudRect = width <= 640
    ? { x: width - 312, y: height - 56, width: 300, height: 44 }
    : { x: width - 14 - 128, y: 76, width: 128, height: 172 };
  return [rail, profile];
}

const VIEWPORTS: Array<[number, number]> = [
  [1440, 900],
  [1280, 720],
  [1024, 768],
  [800, 600],
  [390, 844],
];

describe("HUD-safe FLICK spawn placement", () => {
  it("regression: the 2026-12-20 seeded course never spawns under the HUD", () => {
    for (const [w, h] of VIEWPORTS) {
      const hud = hudFor(w, h);
      const rng = mulberry32(seedFromDateString("2026-12-20:FLICK"));
      for (let i = 0; i < 200; i++) {
        // Radius shrinks 64 -> 44 across the trial; test both ends.
        const r = i % 2 === 0 ? 64 : 44;
        const pos = placeTargetInArena(rng(), rng(), { width: w, height: h }, r, hud);
        expect(circleClearsHud(pos.x, pos.y, r, hud), `${w}x${h} spawn ${i}`).toBe(true);
        expect(pos.x).toBeGreaterThanOrEqual(r);
        expect(pos.x).toBeLessThanOrEqual(w - r);
        expect(pos.y).toBeGreaterThanOrEqual(r);
        expect(pos.y).toBeLessThanOrEqual(h - r);
      }
    }
  });

  it("every seeded date in a 180-day sweep clears the HUD on every viewport", () => {
    const start = Date.UTC(2026, 0, 1);
    for (let day = 0; day < 180; day++) {
      const date = new Date(start + day * 86400000).toISOString().slice(0, 10);
      for (const [w, h] of VIEWPORTS) {
        const hud = hudFor(w, h);
        const rng = mulberry32(seedFromDateString(`${date}:FLICK`));
        for (let i = 0; i < 40; i++) {
          const r = 64 - 20 * (i / 39);
          const pos = placeTargetInArena(rng(), rng(), { width: w, height: h }, r, hud);
          if (!circleClearsHud(pos.x, pos.y, r, hud)) {
            throw new Error(`${date} ${w}x${h} spawn ${i} at ${pos.x},${pos.y} r=${r} intersects HUD`);
          }
        }
      }
    }
  });

  it("placement is deterministic: same draws, same viewport, same spawn", () => {
    const hud = hudFor(1280, 720);
    const a = placeTargetInArena(0.97, 0.02, { width: 1280, height: 720 }, 64, hud);
    const b = placeTargetInArena(0.97, 0.02, { width: 1280, height: 720 }, 64, hud);
    expect(a).toEqual(b);
    // The raw candidate (top-right) sits under the chip rail; the placed
    // target must have been relocated clear of it.
    expect(circleClearsHud(a.x, a.y, 64, hud)).toBe(true);
  });

  it("a draw that already clears the HUD is placed exactly as drawn", () => {
    const hud = hudFor(1280, 720);
    const pos = placeTargetInArena(0.5, 0.5, { width: 1280, height: 720 }, 54, hud);
    expect(pos.x).toBeCloseTo(68 + 0.5 * (1280 - 136));
    expect(circleClearsHud(pos.x, pos.y, 54, hud)).toBe(true);
  });

  it("extreme draws (0 and just under 1) stay in bounds and clear", () => {
    for (const [w, h] of VIEWPORTS) {
      const hud = hudFor(w, h);
      for (const [u, v] of [[0, 0], [0.999999, 0], [0, 0.999999], [0.999999, 0.999999], [1, 1]]) {
        const pos = placeTargetInArena(u, v, { width: w, height: h }, 64, hud);
        expect(circleClearsHud(pos.x, pos.y, 64, hud), `${w}x${h} u=${u} v=${v}`).toBe(true);
      }
    }
  });

  it("pathological tiny arena still returns a finite position", () => {
    const hud = hudFor(320, 240);
    const pos = placeTargetInArena(0.9, 0.1, { width: 320, height: 240 }, 64, hud);
    expect(Number.isFinite(pos.x)).toBe(true);
    expect(Number.isFinite(pos.y)).toBe(true);
  });
});

describe("circle vs HUD rect geometry", () => {
  const rect: HudRect = { x: 100, y: 100, width: 50, height: 50 };
  it("centre inside the rect intersects", () => {
    expect(circleIntersectsRect(125, 125, 10, rect)).toBe(true);
  });
  it("rim overlapping the rect edge intersects", () => {
    expect(circleIntersectsRect(95, 125, 10, rect)).toBe(true);
  });
  it("clear of the rect does not intersect", () => {
    expect(circleIntersectsRect(80, 125, 10, rect)).toBe(false);
  });
  it("padding grows the rect", () => {
    expect(circleIntersectsRect(80, 125, 10, rect, 15)).toBe(true);
    expect(circleIntersectsRect(80, 125, 10, rect, 5)).toBe(false);
  });
});

describe("FLICK target expiry", () => {
  it("expires exactly at the TTL, not before", () => {
    expect(flickTargetExpired(1000, 1000 + FLICK_TARGET_TTL_MS - 1)).toBe(false);
    expect(flickTargetExpired(1000, 1000 + FLICK_TARGET_TTL_MS)).toBe(true);
    expect(flickTargetExpired(1000, 1000 + FLICK_TARGET_TTL_MS + 5000)).toBe(true);
  });
  it("TTL is a reasonable window inside a 30 s trial", () => {
    expect(FLICK_TARGET_TTL_MS).toBeGreaterThanOrEqual(2500);
    expect(FLICK_TARGET_TTL_MS).toBeLessThanOrEqual(6000);
  });
  it("custom TTL is honoured (debug mode)", () => {
    expect(flickTargetExpired(0, 1199, 1200)).toBe(false);
    expect(flickTargetExpired(0, 1200, 1200)).toBe(true);
  });
});
