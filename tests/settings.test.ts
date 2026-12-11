import { describe, it, expect, beforeEach, vi } from "vitest";
import { loadSettings, saveSettings } from "../src/settings";

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
  });
});

describe("settings persistence", () => {
  it("defaults: sound on, reduced motion follows OS, booth unlocked", () => {
    expect(loadSettings()).toEqual({ soundOn: true, reducedMotion: null, boothLock: false });
  });
  it("round-trips saved settings", () => {
    saveSettings({ soundOn: false, reducedMotion: true, boothLock: true });
    expect(loadSettings()).toEqual({ soundOn: false, reducedMotion: true, boothLock: true });
  });
  it("malformed stored values fall back to defaults field by field", () => {
    localStorage.setItem("pulsetriad.v1.settings", JSON.stringify({ soundOn: "yes", boothLock: true }));
    expect(loadSettings()).toEqual({ soundOn: true, reducedMotion: null, boothLock: true });
  });
  it("corrupt JSON loads defaults, never throws", () => {
    localStorage.setItem("pulsetriad.v1.settings", "###");
    expect(loadSettings()).toEqual({ soundOn: true, reducedMotion: null, boothLock: false });
  });
});
