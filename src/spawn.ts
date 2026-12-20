// HUD-safe target placement + FLICK target expiry (pure, no DOM).
//
// Bug this fixes: seeded FLICK spawns used a fixed top offset only, so a
// target could land under the right-hand profile chip rail. The chips sit
// above the canvas, so the target was visually occluded and clicks on its
// centre were eaten by the chip instead of registering as shots. With no
// target expiry, that one spawn could stall the whole trial.
//
// Placement contract:
// - Exactly two RNG draws per spawn (u, v), so the seeded daily sequence
//   order never depends on how many relocations happened.
// - The candidate centre is mapped into the arena inset by the target
//   radius, below any full-width top rail.
// - If the target circle (plus padding) would intersect any HUD rect, the
//   spawn is relocated deterministically: a grid scan of the arena, rotated
//   by a hash of (u, v), picks the first HUD-clear cell. Same seed, same
//   viewport, same spawn, every player, every time.
// - If the HUD somehow covers the whole arena (pathological tiny window),
//   the grid cell farthest from every HUD rect wins instead of failing.

export interface HudRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArenaSize {
  width: number;
  height: number;
}

// A FLICK target that is not hit within this window expires (streak reset,
// recorded as a missed target for the coach) and a fresh target spawns, so
// no single spawn can ever stall the trial.
export const FLICK_TARGET_TTL_MS = 4000;

export function flickTargetExpired(bornMs: number, nowMs: number, ttlMs: number = FLICK_TARGET_TTL_MS): boolean {
  return nowMs - bornMs >= ttlMs;
}

// Circle vs axis-aligned rect intersection, with the rect grown by padPx on
// every side. Touching the padded edge counts as intersecting: a target
// whose rim just grazes a chip is still partly occluded.
export function circleIntersectsRect(
  cx: number, cy: number, r: number, rect: HudRect, padPx = 0,
): boolean {
  const nearestX = Math.max(rect.x - padPx, Math.min(cx, rect.x + rect.width + padPx));
  const nearestY = Math.max(rect.y - padPx, Math.min(cy, rect.y + rect.height + padPx));
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= r * r;
}

export function circleClearsHud(
  cx: number, cy: number, r: number, hudRects: HudRect[], padPx = 10,
): boolean {
  return hudRects.every((rect) => !circleIntersectsRect(cx, cy, r, rect, padPx));
}

const clamp01 = (v: number) => Math.max(0, Math.min(0.999999, Number.isFinite(v) ? v : 0));

// Distance from a point to a rect (0 when inside). Used only for the
// pathological fallback where no grid cell clears the HUD.
function distanceToRect(cx: number, cy: number, rect: HudRect): number {
  const dx = Math.max(rect.x - cx, 0, cx - (rect.x + rect.width));
  const dy = Math.max(rect.y - cy, 0, cy - (rect.y + rect.height));
  return Math.hypot(dx, dy);
}

// Place a target centre from two seeded draws (u, v in [0, 1)) so the whole
// target circle clears every HUD rect. See the contract at the top.
export function placeTargetInArena(
  u: number, v: number, arena: ArenaSize, r: number, hudRects: HudRect[],
): { x: number; y: number } {
  const margin = r + 14;
  const minX = margin;
  const maxX = Math.max(minX, arena.width - margin);
  let minY = margin;
  const maxY = Math.max(minY, arena.height - margin);
  // A full-width top rail is a hard ceiling: spawn below it entirely
  // instead of relying on relocation for a large share of draws.
  for (const rect of hudRects) {
    if (rect.y <= 0 && rect.width >= arena.width * 0.8) {
      minY = Math.max(minY, rect.y + rect.height + r + 10);
    }
  }
  const boundedMaxY = Math.max(minY, maxY);
  const cu = clamp01(u);
  const cv = clamp01(v);
  const candidate = {
    x: minX + cu * (maxX - minX),
    y: minY + cv * (boundedMaxY - minY),
  };
  if (circleClearsHud(candidate.x, candidate.y, r, hudRects)) return candidate;

  // Deterministic relocation: scan a grid over the same bounds, starting at
  // an offset derived from the draws so relocated spawns do not all pile
  // onto the same first clear cell.
  const step = 28;
  const xs: number[] = [];
  for (let x = minX; x <= maxX; x += step) xs.push(x);
  if (xs[xs.length - 1] !== maxX) xs.push(maxX);
  const ys: number[] = [];
  for (let y = minY; y <= boundedMaxY; y += step) ys.push(y);
  if (ys[ys.length - 1] !== boundedMaxY) ys.push(boundedMaxY);
  const total = xs.length * ys.length;
  const start = Math.floor((cu * 997 + cv * 991) * 1000) % total;
  let fallback = candidate;
  let fallbackClearance = -Infinity;
  for (let i = 0; i < total; i++) {
    const idx = (start + i) % total;
    const x = xs[idx % xs.length];
    const y = ys[Math.floor(idx / xs.length)];
    if (circleClearsHud(x, y, r, hudRects)) return { x, y };
    const clearance = Math.min(...hudRects.map((rect) => distanceToRect(x, y, rect)));
    if (clearance > fallbackClearance) {
      fallbackClearance = clearance;
      fallback = { x, y };
    }
  }
  return fallback;
}
