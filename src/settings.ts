// Persisted booth settings. Stored locally only (pulsetriad.v1.settings).
export interface Settings {
  soundOn: boolean;
  // null = follow the OS/browser prefers-reduced-motion setting automatically.
  reducedMotion: boolean | null;
  boothLock: boolean;
}
const KEY = "pulsetriad.v1.settings";
const DEFAULTS: Settings = { soundOn: true, reducedMotion: null, boothLock: false };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      soundOn: typeof parsed.soundOn === "boolean" ? parsed.soundOn : DEFAULTS.soundOn,
      reducedMotion: typeof parsed.reducedMotion === "boolean" ? parsed.reducedMotion : null,
      boothLock: typeof parsed.boothLock === "boolean" ? parsed.boothLock : DEFAULTS.boothLock,
    };
  } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage blocked: settings simply do not persist */ }
}
export function systemReducedMotion(): boolean {
  try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}
export function effectiveReducedMotion(s: Settings): boolean {
  return s.reducedMotion !== null ? s.reducedMotion : systemReducedMotion();
}
