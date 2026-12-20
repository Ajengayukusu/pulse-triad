import { describe, it, expect } from "vitest";
import { isNowPlayingStale, NOW_PLAYING_TIMEOUT_MS } from "../src/display";

describe("display NOW PLAYING watchdog", () => {
  it("fresh live scores are not stale", () => {
    expect(isNowPlayingStale(10000, 10000)).toBe(false);
    expect(isNowPlayingStale(10000, 10000 + NOW_PLAYING_TIMEOUT_MS)).toBe(false);
  });
  it("silence past the timeout is stale (session over or game tab gone)", () => {
    expect(isNowPlayingStale(10000, 10000 + NOW_PLAYING_TIMEOUT_MS + 1)).toBe(true);
    expect(isNowPlayingStale(10000, 10000 + 60000)).toBe(true);
  });
  it("no session ever started is not stale", () => {
    expect(isNowPlayingStale(0, 999999)).toBe(false);
  });
  it("timeout clears the 3 s countdown and 2 s interstitial gaps", () => {
    expect(NOW_PLAYING_TIMEOUT_MS).toBeGreaterThan(3000);
    expect(NOW_PLAYING_TIMEOUT_MS).toBeLessThanOrEqual(10000);
  });
});
