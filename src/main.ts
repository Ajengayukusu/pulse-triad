
import { scoreFlick, scoreReact, scoreTrack, composite, gradeForScore, gradeFromFraction, titleFor, weakestVerdict, median, type FlickMetrics, type ReactMetrics, type TrackMetrics } from "./scoring";
import { loadBoard, saveEntry, loadBest, saveBest, clearBoard, loadOpStats, countSessionStart, countScoreSaved, ensureRollover, loadArchive, boardAsText, boardAsCsv, todayString, saveChampionPace, loadChampionPace, hasOperatorPin, setOperatorPin, verifyOperatorPin, setTodayOverrideForTest, type LoadedChampionPace } from "./store";
import { mulberry32, seedFromDateString, paceDelta, formatPaceDelta, ghostAt, type PaceSample, type GhostSample, type Rng } from "./pace";
import { parseChallengeHash, challengeUrl, challengeVerdict, sanitizeInitials, type Challenge } from "./challenge";
import { Synth } from "./audio";
import { loadSettings, saveSettings, effectiveReducedMotion, type Settings } from "./settings";
import { publish } from "./sync";
import { initDisplay } from "./display";
import { downloadResultCard } from "./resultcard";
import { isTimedState, nextAfterTrial, persistsScores, type State, type TrialName, type SessionMode } from "./session";
import { placeTargetInArena, flickTargetExpired, FLICK_TARGET_TTL_MS, type HudRect } from "./spawn";
import { coachAdvice, emptyRunEvents, type CoachAdvice, type CoachInput, type RunEvents } from "./coach";

// ---------- Offline PWA: production builds only, scoped to the base URL
// ("/" locally, "/pulse-triad/" on GitHub Pages). See public/sw.js. ----------
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .catch(() => { /* offline support is best-effort: the game runs regardless */ });
  });
}

// ---------- Route: #/display is the second-monitor leaderboard view. ----------
const IS_DISPLAY = location.hash.replace(/\/+$/, "") === "#/display";
if (IS_DISPLAY) {
  document.getElementById("app")!.style.display = "none";
  initDisplay();
} else {
  mainGame();
}

function mainGame(): void {
// ---------- Debug / QA mode: ?debug=1 shortens every timed segment. TESTING ONLY. ----------
const params = new URLSearchParams(location.search);
const DEBUG = params.get("debug") === "1";
const TRIAL_MS = DEBUG ? 3000 : 30000;
const COUNTDOWN_MS = DEBUG ? 600 : 3000;
const INTER_MS = DEBUG ? 300 : 2000;
const REACT_HOLD_MIN = DEBUG ? 200 : 800;
const REACT_HOLD_SPAN = DEBUG ? 300 : 1700;
// Idle / booth timeouts. Debug mode shortens them so QA can exercise them fast.
const IDLE_MS = DEBUG ? 5000 : 60000;          // any non-attract screen idle -> attract
const INITIALS_MS = DEBUG ? 2500 : 15000;      // results: initials entry auto-skips
const RESULTS_RETURN_MS = DEBUG ? 6000 : 30000; // results: idle -> attract
const PAUSE_QUIT_MS = DEBUG ? 2500 : 10000;    // paused session auto-quits to attract
const FLICK_TTL_MS = DEBUG ? 1200 : FLICK_TARGET_TTL_MS; // unhit FLICK target expires, fresh one spawns

const TRIAL_NAMES = ["FLICK", "REACT", "TRACK"] as const;

const canvas = document.getElementById("arena") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
let W = 0, H = 0;
function resize(): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize); resize();

const $ = (id: string) => document.getElementById(id)!;
const overlays: Record<string, HTMLElement> = { attract: $("attract"), countdown: $("countdown"), interstitial: $("interstitial"), results: $("results") };
function showOverlay(name: string | null): void {
  for (const [k, el] of Object.entries(overlays)) el.classList.toggle("hidden", k !== name);
}

const synth = new Synth();
let settings: Settings = loadSettings();
let reducedMotion = effectiveReducedMotion(settings);
let muted = !settings.soundOn;
function applySettings(): void {
  reducedMotion = effectiveReducedMotion(settings);
  document.body.classList.toggle("reduced-motion", reducedMotion);
  document.body.classList.toggle("booth-locked-mode", settings.boothLock);
  $("practiceBtn").classList.toggle("booth-locked", settings.boothLock);
  $("settingsBtn").classList.toggle("booth-locked", settings.boothLock);
  $("muteBtn").textContent = muted ? "SOUND OFF" : "SOUND ON";
  $("reducedMotionBtn").textContent = reducedMotion ? "ON" : "OFF";
  $("soundSettingBtn").textContent = muted ? "OFF" : "ON";
  $("opLockBtn").textContent = settings.boothLock ? "BOOTH LOCK: ON" : "BOOTH LOCK: OFF";
}
function setMuted(m: boolean): void {
  muted = m; synth.setMuted(m);
  settings = { ...settings, soundOn: !m }; saveSettings(settings);
  applySettings();
}
$("muteBtn").addEventListener("click", (e) => { e.stopPropagation(); synth.unlock(); setMuted(!muted); if (!muted) { synth.startMusic(); synth.click(); } });
// First gesture anywhere unlocks audio and starts the music loop.
// Capture phase: buttons that stopPropagation still count as gestures.
window.addEventListener("pointerdown", () => { synth.unlock(); if (!muted) synth.startMusic(); }, { capture: true });
window.addEventListener("keydown", () => { synth.unlock(); if (!muted) synth.startMusic(); }, { capture: true });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") synth.unlock(); });
synth.setMuted(muted);
try {
  window.matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => applySettings());
} catch { /* older browser: initial value already applied */ }

// ---------- Adjusted clock: paused time never counts against any timer. ----------
let paused = false;
let pauseAt = 0;
let pauseAccum = 0;
function adjNow(raw = performance.now()): number { return (paused ? pauseAt : raw) - pauseAccum; }

// ---------- Activity / idle tracking (raw wall-clock) ----------
let lastActivity = performance.now();
let lastMoveMark = 0;
function markActivity(raw = performance.now()): void { lastActivity = raw; }

// ---------- Session state ----------
let state: State = "ATTRACT";
let stateStart = performance.now();
let stateDur = 0;
let sessionId = "";
let pointer = { x: -100, y: -100, down: false };
let flick!: FlickState; let react!: ReactState; let track!: TrackState;
let scores = { flick: 0, react: 0, track: 0 };
let savedThisSession = false;
let initialsSkipped = false;
let sessionMode: SessionMode = "booth";
let practiceTrial: TrialName = "FLICK";
let practiceScore = 0;
let operatorOpen = false;
let operatorUnlocked = false; // PIN gate: relocks every time the panel closes
let opClearArmUntil = 0;
let lastLivePublish = 0;
// Counterfactual coach (src/coach.ts): the costly moments of this run,
// recorded as they happen and searched on the results screen.
let runEvents: RunEvents = emptyRunEvents();
let lastCoachInput: CoachInput | null = null;
let lastCoachAdvice: CoachAdvice | null = null;
function recordEvent<T>(list: T[], event: T): void {
  if (list.length < 80) list.push(event); // bounded search, bounded memory
}
// Seeded daily course (see src/pace.ts): separate FLICK / REACT streams so
// FLICK performance can never shift the REACT course. Booth sessions reset
// both from today's date; practice uses random seeds and so never reveals
// the ranked course.
let flickRng: Rng = mulberry32(seedFromDateString(`${todayString()}:FLICK`));
let reactRng: Rng = mulberry32(seedFromDateString(`${todayString()}:REACT`));
function resetCourseRng(mode: SessionMode): void {
  if (mode === "booth") {
    const day = todayString();
    flickRng = mulberry32(seedFromDateString(`${day}:FLICK`));
    reactRng = mulberry32(seedFromDateString(`${day}:REACT`));
  } else {
    flickRng = mulberry32((Math.random() * 4294967296) >>> 0);
    reactRng = mulberry32((Math.random() * 4294967296) >>> 0);
  }
}
// Champion pace race: the pace being raced this session (snapshot at session
// start), and this session's own samples (~4/s, booth trials only; practice
// never records or saves pace).
let champion: LoadedChampionPace | null = null;
let paceSamples: PaceSample[] = [];
let lastPaceSampleAt = 0;
// Champion ghost cursor: this session's own cursor samples (~10/s, booth
// trials only, normalized to playfield fractions). Stored with the pace
// when a saved score ranks #1; practice never records them.
let ghostSamples: GhostSample[] = [];
let lastGhostSampleAt = 0;
// Shareable challenge link (#/challenge/AAA-812-2026-12-19-xx): parsed on
// load and on hash change. The #/display route is matched before mainGame
// runs, so it stays intact.
let challenge: Challenge | null = parseChallengeHash(location.hash);
function renderChallengeBanner(): void {
  const banner = $("challengeBanner");
  if (challenge) {
    banner.textContent = `BEAT ${challenge.initials} ${challenge.composite}`;
    banner.classList.remove("hidden");
  } else {
    banner.textContent = "";
    banner.classList.add("hidden");
  }
}
window.addEventListener("hashchange", () => {
  if (location.hash.replace(/\/+$/, "") === "#/display") { location.reload(); return; }
  challenge = parseChallengeHash(location.hash);
  renderChallengeBanner();
});

interface FlickTarget { x: number; y: number; r: number; born: number; }
interface FlickState { targets: FlickTarget[]; hits: number; shots: number; streak: number; bestStreak: number; hitTimes: number[]; }
interface ReactState { phase: "hold" | "signal" | "decoy" | "pause"; phaseAt: number; holdDur: number; signalAt: number; times: number[]; faults: number; rounds: number; best: number; x: number; y: number; }
interface TrackState { onTime: number; totalTime: number; longestHold: number; curHold: number; cursorPath: number; orbPath: number; lastOrb: { x: number; y: number } | null; lastCursor: { x: number; y: number } | null; trail: Array<{ x: number; y: number; t: number }>; wasOn: boolean; hasHeld: boolean; dropoutStartMs: number | null; }

function newFlick(): FlickState { return { targets: [], hits: 0, shots: 0, streak: 0, bestStreak: 0, hitTimes: [] }; }
// Blank REACT state. The first hold (duration + position) is drawn from the
// course RNG by beginReactTrial() when the trial actually starts, so merely
// constructing state (attract reset, session setup) never consumes the
// seeded sequence.
function newReact(): ReactState { return { phase: "hold", phaseAt: adjNow(), holdDur: REACT_HOLD_MIN, signalAt: 0, times: [], faults: 0, rounds: 0, best: Infinity, x: W / 2, y: H / 2 }; }
function beginReactTrial(now: number): void {
  react = newReact();
  startReactHold(adjNow(now));
}
function newTrack(): TrackState { return { onTime: 0, totalTime: 0, longestHold: 0, curHold: 0, cursorPath: 0, orbPath: 0, lastOrb: null, lastCursor: null, trail: [], wasOn: false, hasHeld: false, dropoutStartMs: null }; }

function setState(next: State, dur = 0): void {
  state = next; stateStart = adjNow(); stateDur = dur;
  document.body.dataset.state = next;
  updateRail();
}
function elapsedInState(now: number): number { return adjNow(now) - stateStart; }
function trialProgress(now: number): number {
  // Clamped both ends: the rAF frame timestamp can sit a hair before the
  // performance.now() captured by setState, which would otherwise yield a
  // small negative progress (and negative pace-sample times).
  return Math.max(0, Math.min(1, elapsedInState(now) / TRIAL_MS));
}

// Live composite estimate: finished trials at their final score plus the
// current trial scored live from its metrics so far (including a live FLICK
// score during FLICK). The champion pace was recorded the same way, so the
// race compares like with like at every elapsed second.
function liveCompositeEstimate(): number {
  switch (state) {
    case "FLICK": return scoreFlick(flickMetrics());
    case "INTER_FLICK": return scores.flick;
    case "REACT": return scores.flick + liveReactScore();
    case "INTER_REACT": return scores.flick + scores.react;
    case "TRACK": return scores.flick + scores.react + liveTrackScore();
    case "RESULTS": return composite(scores.flick, scores.react, scores.track);
    default: return 0;
  }
}
// Elapsed trial seconds on the nominal 0-90 clock (FLICK 0-30, REACT 30-60,
// TRACK 60-90), independent of debug-mode trial shortening.
function paceClockSeconds(now: number): number {
  const base = state === "REACT" || state === "INTER_REACT" ? 30 : state === "TRACK" || state === "RESULTS" ? 60 : 0;
  if (state === "INTER_FLICK") return 30;
  if (state === "INTER_REACT") return 60;
  if (state === "RESULTS") return 90;
  return base + trialProgress(now) * 30;
}
function currentPaceDelta(now: number): number | null {
  if (!champion || sessionMode !== "booth") return null;
  if (!["FLICK", "INTER_FLICK", "REACT", "INTER_REACT", "TRACK", "RESULTS"].includes(state)) return null;
  return paceDelta(champion.samples, paceClockSeconds(now), liveCompositeEstimate());
}
function recordPaceSample(now: number): void {
  if (sessionMode !== "booth") return; // practice never records pace
  const sample = { t: paceClockSeconds(now), score: liveCompositeEstimate() };
  const last = paceSamples[paceSamples.length - 1];
  if (last && sample.t <= last.t) paceSamples[paceSamples.length - 1] = sample;
  else paceSamples.push(sample);
}
function recordGhostSample(now: number): void {
  if (sessionMode !== "booth") return; // practice never records the ghost
  if (pointer.x < 0 || pointer.y < 0 || W <= 0 || H <= 0) return;
  if (ghostSamples.length >= 1000) return; // hard cap, about 10 Hz x 90 s
  const round4 = (v: number) => Math.round(v * 10000) / 10000;
  ghostSamples.push({
    t: Math.round(paceClockSeconds(now) * 100) / 100,
    x: round4(Math.max(0, Math.min(1, pointer.x / W))),
    y: round4(Math.max(0, Math.min(1, pointer.y / H))),
  });
}

function updateRail(): void {
  const label = $("trialLabel");
  const map: Record<State, string> = { ATTRACT: "", COUNTDOWN: "GET READY", FLICK: "TRIAL 1 — FLICK", INTER_FLICK: "FLICK DONE", REACT: "TRIAL 2 — REACT", INTER_REACT: "REACT DONE", TRACK: "TRIAL 3 — TRACK", RESULTS: "RESULTS", PRACTICE_RESULTS: "PRACTICE" };
  label.textContent = map[state];
  const live = liveCompositeEstimate();
  $("liveScore").textContent = String(Math.min(999, live)).padStart(3, "0");
  // Champion pace delta chip: live during booth trials, hidden otherwise
  // (attract, countdown, practice, or no champion to race yet).
  const chip = $("paceChip");
  const delta = currentPaceDelta(performance.now());
  if (challenge && sessionMode === "booth" && ["FLICK", "INTER_FLICK", "REACT", "INTER_REACT", "TRACK"].includes(state)) {
    // Challenge link: the chip is a finish-line target, live estimate
    // against the challenge score to beat.
    const diff = Math.min(999, live) - challenge.composite;
    chip.textContent = diff === 0
      ? `EVEN vs ${challenge.initials} ${challenge.composite}`
      : `${diff > 0 ? "+" : "-"}${Math.abs(diff)} to ${challenge.initials} ${challenge.composite}`;
    chip.classList.remove("hidden");
    chip.classList.toggle("ahead", diff > 0);
    chip.classList.toggle("behind", diff < 0);
  } else if (delta !== null && champion && state !== "RESULTS") {
    chip.textContent = formatPaceDelta(delta, champion.initials);
    chip.classList.remove("hidden");
    chip.classList.toggle("ahead", delta > 0);
    chip.classList.toggle("behind", delta < 0);
  } else chip.classList.add("hidden");
  const seg = (id: string, frac: number) => { const el = $(id) as unknown as SVGCircleElement; const f = Math.max(0, Math.min(1, frac)); el.style.strokeDasharray = `${(37.7 * f).toFixed(1)} 113.1`; el.style.strokeDashoffset = "0"; };
  seg("segFlick", state === "ATTRACT" || state === "COUNTDOWN" ? 0 : 1);
  seg("segReact", ["TRACK", "RESULTS"].includes(state) ? 1 : state === "REACT" || state === "INTER_REACT" ? 0.5 : 0);
  seg("segTrack", state === "RESULTS" ? 1 : state === "TRACK" ? 0.5 : 0);
}
function setChip(id: string, score: number): void {
  const chip = $(id); const g = gradeForScore(score);
  chip.querySelector("strong")!.textContent = g;
  chip.classList.add("done"); chip.setAttribute("data-grade", g);
}
function resetChips(): void {
  for (const id of ["chipFlick", "chipReact", "chipTrack"]) {
    const chip = $(id); chip.querySelector("strong")!.textContent = "—"; chip.classList.remove("done"); chip.removeAttribute("data-grade");
  }
}

// ---------- Flow ----------
function hideAllPanels(): void {
  for (const id of ["practicePicker", "practiceResults", "pauseOverlay", "settingsOverlay", "operatorOverlay"]) $(id).classList.add("hidden");
  operatorOpen = false;
  operatorUnlocked = false; // PIN gate relocks whenever the panel goes away
}
// Reload the champion pace (today's, else yesterday's labelled as such) and
// refresh the attract-screen race line.
function refreshChampion(): void {
  champion = loadChampionPace();
  const line = $("championLine");
  if (champion) {
    line.textContent = champion.isYesterday
      ? `RACE YESTERDAY'S CHAMPION — ${champion.initials} ${champion.composite}`
      : `RACE TODAY'S CHAMPION — ${champion.initials} ${champion.composite}`;
    line.classList.remove("hidden");
  } else {
    line.textContent = "";
    line.classList.add("hidden");
  }
}
function resetSession(): void {
  scores = { flick: 0, react: 0, track: 0 };
  flick = newFlick(); react = newReact(); track = newTrack();
  savedThisSession = false;
  initialsSkipped = false;
  sessionMode = "booth";
  paused = false; pauseAccum = 0;
  attractTarget = pickAttractTarget();
  runEvents = emptyRunEvents();
  lastCoachInput = null;
  lastCoachAdvice = null;
  paceSamples = [];
  ghostSamples = [];
  hideAllPanels();
  resetChips();
  showOverlay("attract");
  renderTop3();
  refreshChampion();
  setState("ATTRACT");
  publish("session-end");
}
function startSession(): void {
  synth.unlock();
  sessionMode = "booth";
  resetCourseRng("booth"); // same seeded course for every player today
  refreshChampion(); // snapshot the pace being raced this session
  runEvents = emptyRunEvents();
  lastCoachInput = null;
  lastCoachAdvice = null;
  paceSamples = [{ t: 0, score: 0 }];
  lastPaceSampleAt = 0;
  ghostSamples = [];
  lastGhostSampleAt = 0;
  sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  scores = { flick: 0, react: 0, track: 0 };
  flick = newFlick(); react = newReact(); track = newTrack();
  savedThisSession = false;
  initialsSkipped = false;
  paused = false; pauseAccum = 0;
  hideAllPanels();
  resetChips();
  countSessionStart();
  showOverlay("countdown");
  $("countTrial").textContent = "TRIAL 1 — FLICK";
  setState("COUNTDOWN", COUNTDOWN_MS);
  publish("session-start", { sessionId });
}
function startPractice(trial: TrialName): void {
  synth.unlock();
  sessionMode = "practice";
  resetCourseRng("practice"); // random seed: practice never reveals the ranked course
  runEvents = emptyRunEvents();
  lastCoachInput = null;
  lastCoachAdvice = null;
  paceSamples = []; // practice never records or saves pace
  ghostSamples = []; // practice never records or saves the ghost either
  practiceTrial = trial;
  sessionId = `practice-${Date.now()}`;
  scores = { flick: 0, react: 0, track: 0 };
  flick = newFlick(); react = newReact(); track = newTrack();
  paused = false; pauseAccum = 0;
  hideAllPanels();
  resetChips();
  showOverlay("countdown");
  $("countTrial").textContent = `PRACTICE — ${trial}`;
  setState("COUNTDOWN", COUNTDOWN_MS);
}
function showPracticeResults(): void {
  const name = practiceTrial;
  practiceScore = name === "FLICK" ? scores.flick : name === "REACT" ? scores.react : scores.track;
  $("practiceTitle").textContent = `PRACTICE — ${name}`;
  $("practiceScore").textContent = String(practiceScore).padStart(3, "0");
  const fm = flickMetrics(), rm = reactMetrics(), tm = trackMetrics();
  $("practiceMetrics").textContent = name === "FLICK"
    ? `${fm.hits} hits · ${fm.shots ? Math.round((fm.hits / fm.shots) * 100) : 0}% accuracy · ${Math.round(fm.avgTimeToHitMs)} ms average`
    : name === "REACT"
      ? `${Math.round(rm.medianMs)} ms median · ${rm.faults} faults · ${rm.rounds} rounds`
      : `${Math.round(tm.onTargetPct)}% on target · smoothness ${tm.smoothness.toFixed(2)}`;
  showOverlay(null);
  $("practiceResults").classList.remove("hidden");
  setState("PRACTICE_RESULTS");
  publish("session-end"); // trials are done: NOW PLAYING clears on the display
}

// ---------- Pause (Esc / P during a trial): the adjusted clock freezes. ----------
function inTrial(): boolean {
  return isTimedState(state);
}
function pauseGame(): void {
  if (paused || !inTrial()) return;
  paused = true; pauseAt = performance.now();
  $("pauseOverlay").classList.remove("hidden");
}
function resumeGame(): void {
  if (!paused) return;
  pauseAccum += performance.now() - pauseAt;
  paused = false;
  $("pauseOverlay").classList.add("hidden");
  markActivity();
}

// ---------- Operator view (Shift+O) ----------
function renderOpStats(): void {
  const s = loadOpStats();
  $("opStats").innerHTML =
    `Sessions started today: <strong>${s.sessions}</strong><br/>` +
    `Scores saved today: <strong>${s.saved}</strong><br/>` +
    `Leaderboard entries today: <strong>${loadBoard().length}</strong><br/>` +
    `Current state: <strong>${state}</strong>`;
}
function renderOpPinControls(): void {
  const has = hasOperatorPin();
  $("opPinSetBtn").textContent = has ? "CHANGE PIN" : "SET PIN";
  $("opPinRemoveBtn").classList.toggle("hidden", !has);
}
function showOperatorBody(): void {
  $("opPinGate").classList.add("hidden");
  $("opBody").classList.remove("hidden");
  const btn = $("opClearBtn"); btn.textContent = "CLEAR TODAY'S LEADERBOARD"; btn.classList.remove("confirm");
  renderOpStats();
  renderOpPinControls();
  applySettings();
}
function openOperator(): void {
  operatorOpen = true;
  opClearArmUntil = 0;
  $("operatorOverlay").classList.remove("hidden");
  // Optional PIN gate: if a PIN is set, stats and actions stay hidden until
  // it is entered. Closing the panel relocks it (see closeOperator).
  if (hasOperatorPin() && !operatorUnlocked) {
    $("opBody").classList.add("hidden");
    $("opPinGate").classList.remove("hidden");
    ($("opPinEntry") as HTMLInputElement).value = "";
    $("opPinStatus").textContent = "";
    ($("opPinEntry") as HTMLInputElement).focus();
  } else showOperatorBody();
}
function closeOperator(): void {
  operatorOpen = false;
  operatorUnlocked = false; // relock on close
  ($("opPinEntry") as HTMLInputElement).value = "";
  ($("opPinNew") as HTMLInputElement).value = "";
  $("operatorOverlay").classList.add("hidden");
}
function tryUnlockOperator(): void {
  const entry = $("opPinEntry") as HTMLInputElement;
  if (verifyOperatorPin(entry.value)) {
    operatorUnlocked = true;
    entry.value = "";
    $("opPinStatus").textContent = "";
    showOperatorBody();
  } else {
    entry.value = "";
    $("opPinStatus").textContent = "Wrong PIN.";
    entry.focus();
  }
}
// Close the coach event record at a trial buzzer: FLICK targets still
// standing (given a fair chance to be hit) and an open TRACK dropout.
function closeTrialEvents(now: number): void {
  if (state === "FLICK") {
    for (const t of flick.targets) {
      if (adjNow(now) - t.born >= 700) {
        recordEvent(runEvents.flickMisses, { kind: "unhit-at-end" as const, atMs: elapsedInState(now) });
      }
    }
  } else if (state === "TRACK" && track.dropoutStartMs !== null) {
    const endMs = elapsedInState(now);
    recordEvent(runEvents.trackDropouts, { startMs: track.dropoutStartMs, durationMs: endMs - track.dropoutStartMs });
    track.dropoutStartMs = null;
  }
}
function finishTrial(now: number): void {
  closeTrialEvents(now);
  if (sessionMode === "practice") {
    if (state === "FLICK") { scores.flick = scoreFlick(flickMetrics()); setChip("chipFlick", scores.flick); }
    else if (state === "REACT") { scores.react = scoreReact(reactMetrics()); setChip("chipReact", scores.react); }
    else if (state === "TRACK") { scores.track = scoreTrack(trackMetrics()); setChip("chipTrack", scores.track); }
    showPracticeResults();
    return;
  }
  if (state === "FLICK") {
    scores.flick = scoreFlick(flickMetrics()); setChip("chipFlick", scores.flick);
    recordPaceSample(now);
    showInter(scores.flick, "FLICK COMPLETE", "NEXT — REACT"); setState(nextAfterTrial(state, sessionMode), INTER_MS);
  } else if (state === "REACT") {
    scores.react = scoreReact(reactMetrics()); setChip("chipReact", scores.react);
    recordPaceSample(now);
    showInter(scores.react, "REACT COMPLETE", "NEXT — TRACK"); setState(nextAfterTrial(state, sessionMode), INTER_MS);
  } else if (state === "TRACK") {
    scores.track = scoreTrack(trackMetrics()); setChip("chipTrack", scores.track);
    recordPaceSample(now);
    showResults(); setState(nextAfterTrial(state, sessionMode));
  }
  void now;
}
function showInter(score: number, label: string, next: string): void {
  $("interScore").textContent = String(score).padStart(3, "0");
  $("interLabel").textContent = label; $("interNext").textContent = next;
  showOverlay("interstitial");
}
function flickMetrics(): FlickMetrics {
  const avg = flick.hitTimes.length ? flick.hitTimes.reduce((a, b) => a + b, 0) / flick.hitTimes.length : 0;
  return { hits: flick.hits, shots: flick.shots, avgTimeToHitMs: avg, bestStreak: flick.bestStreak };
}
function reactMetrics(): ReactMetrics {
  return { medianMs: median(react.times), bestMs: react.best === Infinity ? 0 : react.best, faults: react.faults, rounds: react.rounds };
}
function trackMetrics(): TrackMetrics {
  const pct = track.totalTime > 0 ? (track.onTime / track.totalTime) * 100 : 0;
  // Tuned in Phase 3: frame-sampled cursor paths run ~1.07x the orb path even
  // for near-perfect tracking, so the original 1.15 baseline left smoothness
  // at ~0.1 for the best possible play (a dead 20% of the TRACK score).
  // 1.35 makes the component live for good tracking, still ~0 for loose play.
  const smoothness = track.orbPath > 0 ? Math.max(0, Math.min(1, 1.35 - track.cursorPath / Math.max(1, track.orbPath))) : 0;
  return { onTargetPct: pct, longestHoldS: track.longestHold / 1000, smoothness };
}
function liveReactScore(): number { return state === "REACT" ? scoreReact(reactMetrics()) : scores.react; }
function liveTrackScore(): number { return state === "TRACK" ? scoreTrack(trackMetrics()) : scores.track; }

function showResults(): void {
  showOverlay("results");
  const total = composite(scores.flick, scores.react, scores.track);
  const grade = gradeFromFraction(total / 999);
  $("finalGrade").textContent = grade;
  $("finalScore").textContent = String(total).padStart(3, "0");
  $("finalTitle").textContent = titleFor(scores.flick, scores.react, scores.track);
  const fm = flickMetrics(), rm = reactMetrics(), tm = trackMetrics();
  $("breakdown").innerHTML = [
    ["FLICK", scores.flick, `${fm.hits} hits · ${fm.shots ? Math.round((fm.hits / fm.shots) * 100) : 0}% acc · ${Math.round(fm.avgTimeToHitMs)} ms avg`],
    ["REACT", scores.react, `${Math.round(rm.medianMs)} ms median · ${rm.faults} faults`],
    ["TRACK", scores.track, `${Math.round(tm.onTargetPct)}% on target · ${tm.smoothness.toFixed(2)} smooth`],
  ].map(([t, s, m]) => `<div class="break-cell"><div class="t">${t} — ${gradeForScore(Number(s))}</div><div class="s">${String(s).padStart(3, "0")}</div><div class="m">${m}</div></div>`).join("");
  $("verdict").textContent = weakestVerdict(scores.flick, scores.react, scores.track);
  const best = loadBest(); // personal best from before this run
  $("rankLine").textContent = total > best && best > 0 ? "New personal best!" : "";
  // Counterfactual coach: search this run's recorded moments for the one
  // change worth the most points. No meaningful change, no line: the
  // weakest-skill verdict above stands alone.
  lastCoachInput = {
    flick: fm, react: rm, track: tm, trackTotalMs: track.totalTime,
    events: {
      flickMisses: [...runEvents.flickMisses],
      reactFaults: [...runEvents.reactFaults],
      trackDropouts: [...runEvents.trackDropouts],
    },
    context: {
      champion: champion
        ? { initials: champion.initials, composite: champion.composite, isYesterday: champion.isYesterday }
        : null,
      personalBest: best,
    },
  };
  renderCoach(false);
  // Champion pace verdict against the pace raced this session.
  const paceLine = $("paceResultLine");
  if (!champion) paceLine.textContent = "No champion pace yet — save a #1 score to set the pace.";
  else {
    const who = champion.isYesterday ? `yesterday's champion ${champion.initials}` : `champion ${champion.initials}`;
    const diff = total - champion.composite;
    paceLine.textContent = diff > 0
      ? `You beat ${who}'s pace by ${diff}.`
      : diff < 0
        ? `Behind ${who}'s pace by ${-diff} — run it back.`
        : `Dead even with ${who}'s pace.`;
  }
  // Challenge link verdict, when this session came from a challenge.
  const challengeLine = $("challengeResultLine");
  if (!challenge) challengeLine.textContent = "";
  else {
    const verdict = challengeVerdict(total, challenge);
    challengeLine.textContent = verdict === "beat"
      ? `Challenge beaten: you beat ${challenge.initials} ${challenge.composite} by ${total - challenge.composite}.`
      : verdict === "missed"
        ? `Challenge missed: ${challenge.initials} ${challenge.composite} stands, short by ${challenge.composite - total}.`
        : `Dead even with ${challenge.initials} ${challenge.composite}: the challenge stands.`;
  }
  $("challengeBtn").textContent = "COPY CHALLENGE LINK";
  if (persistsScores(sessionMode)) saveBest(total);
  $("saveRow").classList.remove("hidden");
  initialsSkipped = false;
  const input = $("initials") as HTMLInputElement; input.value = ""; input.disabled = false;
  ($("saveBtn") as HTMLButtonElement).disabled = false;
  renderBoardMini(null);
  synth.sting();
  publish("session-end"); // trials are done: NOW PLAYING clears on the display
}
// Render (or re-render after a #1 save) the ONE CHANGE coach line.
function renderCoach(alreadyChampion: boolean): void {
  const line = $("coachLine");
  lastCoachAdvice = lastCoachInput
    ? coachAdvice({ ...lastCoachInput, context: { ...lastCoachInput.context, alreadyChampion } })
    : null;
  if (lastCoachAdvice) {
    line.textContent = lastCoachAdvice.text;
    line.classList.remove("hidden");
  } else {
    line.textContent = "";
    line.classList.add("hidden");
  }
}
function renderTop3(): void {
  const board = loadBoard().slice(0, 3);
  $("top3").innerHTML = board.length ? "TODAY'S TOP 3<br/>" + board.map((e, i) => `${i + 1}. ${e.initials} — ${String(e.composite).padStart(3, "0")}`).join("<br/>") : "TODAY'S TOP 3<br/>No scores yet — set the first one.";
}
function renderBoardMini(highlightSession: string | null): void {
  const board = loadBoard();
  $("boardMini").innerHTML = board.length ? `<strong>Today's Board</strong><table>${board.map((e) => `<tr${e.sessionId === highlightSession ? ' style="background:#FFF0B8;font-weight:700"' : ""}><td>${e.initials}</td><td>${String(e.composite).padStart(3, "0")}</td><td>${e.grade}</td></tr>`).join("")}</table>` : "";
}
function saveScore(): void {
  if (savedThisSession || state !== "RESULTS" || !persistsScores(sessionMode)) return;
  const input = ($("initials") as HTMLInputElement).value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "ACE";
  const total = composite(scores.flick, scores.react, scores.track);
  const { rank } = saveEntry({ initials: input, composite: total, flick: scores.flick, react: scores.react, track: scores.track, grade: gradeFromFraction(total / 999), timestamp: Date.now(), sessionId });
  savedThisSession = true;
  // A saved #1 becomes the new champion pace for everyone after them.
  // (Only on save, only at rank 1, booth only: saveScore already guards
  // persistsScores, and practice never records samples.)
  let paceSaved = false;
  if (rank === 1 && paceSamples.length) {
    saveChampionPace({
      date: todayString(), initials: input, composite: total, samples: paceSamples,
      ...(ghostSamples.length ? { ghost: ghostSamples } : {}),
    });
    paceSaved = true;
    refreshChampion();
  }
  if (paceSaved) {
    // The results screen must tell the truth immediately: the pace (and
    // ghost) are stored now, so "No champion pace yet" would be stale,
    // and the coach line must aim at the personal best, not at yourself.
    $("paceResultLine").textContent = ghostSamples.length
      ? "You set today's champion pace. Next players race your ghost cursor."
      : "You set today's champion pace.";
    renderCoach(true);
  }
  countScoreSaved();
  publish("board-updated", { sessionId });
  ($("saveBtn") as HTMLButtonElement).disabled = true;
  ($("initials") as HTMLInputElement).disabled = true;
  $("saveRow").classList.add("hidden"); // saved: initials entry is done
  $("rankLine").textContent = rank > 0 ? `You are #${rank} today.` : "Saved to today's board.";
  renderBoardMini(sessionId);
}

// ---------- Input ----------
// On window, not canvas: the cursor keeps tracking while it crosses HUD
// chips instead of freezing at the chip edge mid-TRACK.
window.addEventListener("pointermove", (e) => {
  pointer.x = e.clientX; pointer.y = e.clientY;
  const now = performance.now();
  if (now - lastMoveMark > 400) { lastMoveMark = now; markActivity(now); }
});
canvas.addEventListener("pointerdown", (e) => {
  pointer.x = e.clientX; pointer.y = e.clientY; synth.unlock(); markActivity();
  if (paused || operatorOpen) return;
  if (state === "ATTRACT") { startSession(); return; }
  if (state === "FLICK") flickClick();
  else if (state === "REACT") reactClick();
});
$("startBtn").addEventListener("click", (e) => { e.stopPropagation(); markActivity(); synth.click(); if (state === "ATTRACT") startSession(); });
$("saveBtn").addEventListener("click", () => { markActivity(); saveScore(); });
$("skipBtn").addEventListener("click", () => { if (state === "RESULTS") resetSession(); });
$("doneBtn").addEventListener("click", () => { if (state === "RESULTS") resetSession(); });
$("runBackBtn").addEventListener("click", () => { if (state === "RESULTS") startSession(); });
// The challenge this result issues: the initials on the results screen
// (saved, typed, or the ACE default), today's date, the composite to beat.
function issuedChallenge(): Challenge {
  const typed = ($("initials") as HTMLInputElement).value;
  return {
    initials: sanitizeInitials(typed),
    composite: composite(scores.flick, scores.react, scores.track),
    date: todayString(),
  };
}
let lastChallengeLink = "";
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch { return false; }
  }
}
$("challengeBtn").addEventListener("click", async () => {
  if (state !== "RESULTS") return;
  markActivity();
  lastChallengeLink = challengeUrl(location.href, issuedChallenge());
  const ok = await copyText(lastChallengeLink);
  const btn = $("challengeBtn");
  btn.textContent = ok ? "LINK COPIED \u2713" : "COPY FAILED";
  window.setTimeout(() => { btn.textContent = "COPY CHALLENGE LINK"; }, 2500);
});
$("cardBtn").addEventListener("click", () => {
  if (state !== "RESULTS") return;
  const total = composite(scores.flick, scores.react, scores.track);
  const issued = issuedChallenge();
  lastChallengeLink = challengeUrl(location.href, issued);
  void downloadResultCard({
    composite: total, grade: gradeFromFraction(total / 999),
    title: titleFor(scores.flick, scores.react, scores.track),
    flick: scores.flick, react: scores.react, track: scores.track, date: new Date(),
    url: lastChallengeLink,
    urlLabel: `Scan to beat ${issued.initials} ${issued.composite}`,
  });
});
// Practice
$("practiceBtn").addEventListener("click", (e) => { e.stopPropagation(); markActivity(); if (state === "ATTRACT" && !settings.boothLock) $("practicePicker").classList.remove("hidden"); });
$("practiceClose").addEventListener("click", () => { $("practicePicker").classList.add("hidden"); });
document.querySelectorAll<HTMLButtonElement>(".practice-choice").forEach((btn) => {
  btn.addEventListener("click", () => { const t = btn.dataset.trial as TrialName; $("practicePicker").classList.add("hidden"); if (state === "ATTRACT") startPractice(t); });
});
$("practiceAgain").addEventListener("click", () => { if (state === "PRACTICE_RESULTS") startPractice(practiceTrial); });
$("practiceDone").addEventListener("click", () => { if (state === "PRACTICE_RESULTS") resetSession(); });
// Pause
$("resumeBtn").addEventListener("click", () => resumeGame());
$("quitBtn").addEventListener("click", () => { paused = false; resetSession(); });
// Settings
$("settingsBtn").addEventListener("click", (e) => { e.stopPropagation(); markActivity(); if (state === "ATTRACT" && !settings.boothLock) { applySettings(); $("settingsOverlay").classList.remove("hidden"); } });
$("settingsClose").addEventListener("click", () => { $("settingsOverlay").classList.add("hidden"); });
$("reducedMotionBtn").addEventListener("click", () => {
  settings = { ...settings, reducedMotion: !reducedMotion }; saveSettings(settings); applySettings();
});
$("soundSettingBtn").addEventListener("click", () => { synth.unlock(); setMuted(!muted); if (!muted) { synth.startMusic(); synth.click(); } });
// Operator
$("opCloseBtn").addEventListener("click", () => closeOperator());
$("opClearBtn").addEventListener("click", () => {
  const btn = $("opClearBtn");
  const now = performance.now();
  if (now > opClearArmUntil) {
    opClearArmUntil = now + 3000;
    btn.textContent = "CONFIRM CLEAR?"; btn.classList.add("confirm");
    window.setTimeout(() => { if (performance.now() > opClearArmUntil) { btn.textContent = "CLEAR TODAY'S LEADERBOARD"; btn.classList.remove("confirm"); } }, 3100);
    return;
  }
  opClearArmUntil = 0;
  clearBoard(); // also clears the champion pace
  publish("board-updated", {});
  btn.textContent = "CLEAR TODAY'S LEADERBOARD"; btn.classList.remove("confirm");
  renderOpStats(); renderTop3(); refreshChampion();
});
// Operator export: copy today's board as plain text. The generated text is
// kept in lastCopyText so QA can read it back exactly (see __PULSE__).
let lastCopyText = "";
$("opCopyBtn").addEventListener("click", async () => {
  lastCopyText = boardAsText();
  const status = $("opCopyStatus");
  let ok = false;
  try { await navigator.clipboard.writeText(lastCopyText); ok = true; }
  catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = lastCopyText; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    } catch { ok = false; }
  }
  status.textContent = ok ? "Copied — today's board is on the clipboard." : "Copy failed — the board text could not be copied.";
  const btn = $("opCopyBtn");
  btn.textContent = ok ? "COPIED ✓" : "COPY RESULTS AS TEXT";
  window.setTimeout(() => { btn.textContent = "COPY RESULTS AS TEXT"; }, 2500);
});
// Operator export: download today's board as CSV. Kept in lastCsvText so QA
// can read it back exactly (see __PULSE__).
let lastCsvText = "";
$("opCsvBtn").addEventListener("click", () => {
  lastCsvText = boardAsCsv();
  const blob = new Blob([lastCsvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pulse-triad-board-${todayString()}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
});
// Kiosk mode: fullscreen + screen wake lock, both feature-detected.
// Toggling off (or leaving fullscreen with Esc) releases the wake lock.
let kioskOn = false;
let wakeLock: { release: () => Promise<void> } | null = null;
async function acquireWakeLock(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } };
    if (!nav.wakeLock) return false;
    wakeLock = await nav.wakeLock.request("screen");
    return true;
  } catch { wakeLock = null; return false; }
}
async function releaseWakeLock(): Promise<void> {
  try { await wakeLock?.release(); } catch { /* already released */ }
  wakeLock = null;
}
function renderKioskBtn(): void {
  $("opKioskBtn").textContent = kioskOn ? "KIOSK MODE: ON" : "KIOSK MODE: OFF";
}
async function setKiosk(on: boolean): Promise<void> {
  const status = $("opKioskStatus");
  if (on) {
    let fullscreen = false;
    try {
      if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        fullscreen = true;
      }
    } catch { fullscreen = false; }
    const awake = await acquireWakeLock();
    kioskOn = fullscreen || awake;
    status.textContent = kioskOn
      ? `Kiosk on${fullscreen ? " (fullscreen" : " ("}${fullscreen && awake ? " + " : ""}${awake ? "wake lock" : ""}).`
      : "Kiosk unavailable in this browser (no fullscreen or wake lock).";
  } else {
    kioskOn = false;
    await releaseWakeLock();
    try { if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* already windowed */ }
    status.textContent = "Kiosk off.";
  }
  renderKioskBtn();
}
$("opKioskBtn").addEventListener("click", () => { void setKiosk(!kioskOn); });
document.addEventListener("fullscreenchange", () => {
  // Operator pressed Esc / swiped out of fullscreen: kiosk is over, so the
  // wake lock goes too and the button tells the truth.
  if (kioskOn && !document.fullscreenElement) {
    kioskOn = false;
    void releaseWakeLock();
    renderKioskBtn();
    $("opKioskStatus").textContent = "Kiosk off (fullscreen exited).";
  }
});
document.addEventListener("visibilitychange", () => {
  // Wake locks are auto-released when the tab hides; reacquire on return.
  if (kioskOn && document.visibilityState === "visible" && !wakeLock) void acquireWakeLock();
});
// Operator PIN gate + set/change/remove (deterrent only, hashed in store).
$("opPinUnlockBtn").addEventListener("click", () => tryUnlockOperator());
$("opPinCloseBtn").addEventListener("click", () => closeOperator());
$("opPinEntry").addEventListener("keydown", (e) => { if (e.key === "Enter") tryUnlockOperator(); });
function submitNewPin(): void {
  const input = $("opPinNew") as HTMLInputElement;
  const pin = input.value.trim();
  const status = $("opPinSetStatus");
  if (!/^\d{4,12}$/.test(pin)) {
    status.textContent = "PIN must be 4-12 digits.";
    return;
  }
  setOperatorPin(pin);
  input.value = "";
  operatorUnlocked = true; // stays unlocked until the panel closes, then relocks
  renderOpPinControls();
  status.textContent = "PIN set. It will be required next time the operator panel opens.";
}
$("opPinSetBtn").addEventListener("click", () => submitNewPin());
$("opPinNew").addEventListener("keydown", (e) => { if (e.key === "Enter") submitNewPin(); });
$("opPinRemoveBtn").addEventListener("click", () => {
  setOperatorPin(null);
  ($("opPinNew") as HTMLInputElement).value = "";
  renderOpPinControls();
  $("opPinSetStatus").textContent = "PIN removed. The operator panel opens without one.";
});
$("opLockBtn").addEventListener("click", () => {
  settings = { ...settings, boothLock: !settings.boothLock }; saveSettings(settings); applySettings();
});
$("opDisplayBtn").addEventListener("click", () => {
  window.open(`${location.pathname}${location.search}#/display`, "_blank");
});
window.addEventListener("keydown", (e) => {
  markActivity();
  // Typing in a text field (initials, PIN) must never trigger game keys:
  // Shift+O, P and Enter are characters there, not commands. Escape still
  // works so panels can always be closed.
  const target = e.target as HTMLElement | null;
  const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" || target.isContentEditable);
  if (typing && e.key !== "Escape") return;
  if (e.shiftKey && (e.key === "O" || e.key === "o")) { e.preventDefault(); if (operatorOpen) closeOperator(); else openOperator(); return; }
  if (e.key === "Escape") {
    if (operatorOpen) { closeOperator(); return; }
    if (!$("settingsOverlay").classList.contains("hidden")) { $("settingsOverlay").classList.add("hidden"); return; }
    if (!$("practicePicker").classList.contains("hidden")) { $("practicePicker").classList.add("hidden"); return; }
    if (paused) { resumeGame(); return; }
    if (inTrial()) { pauseGame(); return; }
    return;
  }
  if ((e.key === "p" || e.key === "P") && !e.shiftKey && !operatorOpen) {
    if (paused) resumeGame(); else if (inTrial()) pauseGame();
    return;
  }
  if (e.key === "Enter" && state === "ATTRACT" && !operatorOpen) startSession();
});

// ---------- FLICK ----------
// Live HUD geometry (top rail + profile chip rail) so spawns can be kept
// clear of it. Measured per spawn: cheap, and always current after resize.
function hudRects(): HudRect[] {
  return [$("rail"), $("profileRail")].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}
function spawnFlickTarget(now: number): void {
  const prog = trialProgress(now);
  const r = 64 - 20 * prog;
  // Seeded course: spawn positions come from the daily FLICK stream (two
  // draws per spawn), so every booth player today sees the same sequence.
  // Placement is HUD-safe: a target never spawns under the rail or the
  // profile chips, where it would be occluded and its clicks eaten.
  const pos = placeTargetInArena(flickRng(), flickRng(), { width: W, height: H }, r, hudRects());
  flick.targets.push({ x: pos.x, y: pos.y, r, born: now });
}
function flickClick(): void {
  const now = adjNow();
  flick.shots++;
  const idx = flick.targets.findIndex((t) => Math.hypot(pointer.x - t.x, pointer.y - t.y) <= t.r);
  if (idx >= 0) {
    const [t] = flick.targets.splice(idx, 1);
    flick.hits++; flick.streak++; flick.bestStreak = Math.max(flick.bestStreak, flick.streak);
    flick.hitTimes.push(now - t.born);
    synth.hit();
  } else {
    flick.streak = 0; synth.miss();
    recordEvent(runEvents.flickMisses, { kind: "missed-shot" as const, atMs: elapsedInState(performance.now()) });
  }
}
function updateFlick(now: number, dt: number): void {
  void dt;
  const t = adjNow(now);
  // Unhit targets expire: no single spawn can stall the trial, and the
  // expiry is recorded as a coachable missed moment.
  const alive: FlickTarget[] = [];
  for (const target of flick.targets) {
    if (flickTargetExpired(target.born, t, FLICK_TTL_MS)) {
      flick.streak = 0;
      recordEvent(runEvents.flickMisses, { kind: "expired" as const, atMs: elapsedInState(now) });
    } else alive.push(target);
  }
  flick.targets = alive;
  const want = trialProgress(now) > 0.75 ? 2 : 1;
  while (flick.targets.length < want) spawnFlickTarget(t);
}

// ---------- REACT ----------
function reactClick(): void {
  const now = adjNow();
  const fault = (kind: "early" | "decoy" | "too-fast") => {
    react.faults++; synth.fault();
    recordEvent(runEvents.reactFaults, { kind, atMs: elapsedInState(performance.now()) });
  };
  if (react.phase === "hold" || react.phase === "pause") { fault("early"); startReactHold(now); return; }
  if (react.phase === "decoy") { fault("decoy"); startReactHold(now); return; }
  if (react.phase === "signal") {
    const rt = now - react.signalAt;
    if (rt < 80) { fault("too-fast"); }
    else { react.times.push(rt); react.best = Math.min(react.best, rt); react.rounds++; synth.signal(); }
    startReactHold(now);
  }
}
function startReactHold(now: number): void {
  react.phase = "hold"; react.phaseAt = now;
  // Seeded course: hold duration and signal position come from the daily
  // REACT stream, same sequence for every booth player today.
  react.holdDur = REACT_HOLD_MIN + reactRng() * REACT_HOLD_SPAN;
  // Same HUD-safe placement as FLICK (radius covers the diamond and its
  // label), still exactly two draws from the seeded REACT stream.
  const pos = placeTargetInArena(reactRng(), reactRng(), { width: W, height: H }, 70, hudRects());
  react.x = pos.x;
  react.y = pos.y;
}
function updateReact(now: number): void {
  const t = adjNow(now);
  if (react.phase === "hold" && t - react.phaseAt >= react.holdDur) {
    // Decoy roll is drawn on every hold expiry (even before the first
    // completed round, when it cannot fire) so the decoy sequence lines up
    // by round index for every player on today's seeded course.
    const decoyRoll = reactRng();
    const isDecoy = react.rounds >= 1 && decoyRoll < 0.3;
    react.phase = isDecoy ? "decoy" : "signal";
    react.signalAt = t;
    if (!isDecoy) synth.tick();
  } else if ((react.phase === "signal" || react.phase === "decoy") && t - react.signalAt > (DEBUG ? 900 : 1600)) {
    startReactHold(t); // missed signal: no fault, next round
  }
}

// ---------- TRACK ----------
function orbPos(now: number): { x: number; y: number } {
  const t = elapsedInState(now) / 1000;
  // Tuned in Phase 3: at the original +60% ramp even a 20 ms-lag tracking bot
  // held only 60% on-target, capping TRACK at C for perfect play. +45% keeps
  // the ramp demanding while making the top grades reachable.
  const speed = 1 + 0.45 * trialProgress(now);
  const cx = W / 2, cy = (H + 60) / 2;
  const ax = Math.max(80, W * 0.32), ay = Math.max(70, H * 0.28);
  const x = cx + ax * Math.sin(t * 0.9 * speed) + ax * 0.35 * Math.sin(t * 2.3 * speed + 1.7);
  const y = cy + ay * Math.sin(t * 1.3 * speed + 0.6) + ay * 0.3 * Math.cos(t * 1.9 * speed);
  return { x, y };
}
function updateTrack(now: number, dt: number): void {
  const orb = orbPos(now);
  track.totalTime += dt;
  if (track.lastOrb) track.orbPath += Math.hypot(orb.x - track.lastOrb.x, orb.y - track.lastOrb.y);
  if (track.lastCursor && pointer.x > 0) track.cursorPath += Math.hypot(pointer.x - track.lastCursor.x, pointer.y - track.lastCursor.y);
  track.lastOrb = orb; track.lastCursor = { x: pointer.x, y: pointer.y };
  const on = Math.hypot(pointer.x - orb.x, pointer.y - orb.y) <= 58;
  if (on) { track.onTime += dt; track.curHold += dt; track.longestHold = Math.max(track.longestHold, track.curHold); }
  else track.curHold = 0;
  // Coach dropout segments: off the orb after having held it. The opening
  // approach (before the first hold) is not a dropout.
  const elapsedMs = elapsedInState(now);
  if (on) {
    if (track.dropoutStartMs !== null) {
      recordEvent(runEvents.trackDropouts, { startMs: track.dropoutStartMs, durationMs: elapsedMs - track.dropoutStartMs });
      track.dropoutStartMs = null;
    }
    track.hasHeld = true;
  } else if (track.hasHeld && track.wasOn && track.dropoutStartMs === null) {
    track.dropoutStartMs = elapsedMs;
  }
  track.wasOn = on;
  const tt = adjNow(now);
  track.trail.push({ x: orb.x, y: orb.y, t: tt });
  while (track.trail.length && tt - track.trail[0].t > 450) track.trail.shift();
  if (reducedMotion) track.trail.length = 0; // reduced motion: no trail effect
}

// ---------- Attract demo (self-playing ghost) ----------
// The ghost demo must never travel over the central title/tagline text block:
// targets are only placed outside the text zone, and the ghost fades out
// while its path crosses the zone.
let attractTarget = { x: 300, y: 300, r: 52 };
let ghost = { x: 200, y: 200 };
function attractTextZone(): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const root = $("attract");
  for (const child of Array.from(root.children)) {
    const r = (child as HTMLElement).getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top);
    x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
  }
  if (!isFinite(x0)) { x0 = W * 0.3; x1 = W * 0.7; y0 = H * 0.25; y1 = H * 0.75; }
  const pad = 30;
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}
function inZone(x: number, y: number, z: { x0: number; y0: number; x1: number; y1: number }): boolean {
  return x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1;
}
function pickAttractTarget(): { x: number; y: number; r: number } {
  const z = attractTextZone();
  const r = 44 + Math.random() * 20;
  for (let i = 0; i < 40; i++) {
    const x = 100 + Math.random() * Math.max(10, W - 200);
    const y = 110 + Math.random() * Math.max(10, H - 190);
    if (!inZone(x, y, z)) return { x, y, r };
  }
  // Fallback: a corner, always outside the central zone.
  return { x: 110, y: 120, r };
}
function updateAttract(now: number): void {
  void now;
  if (reducedMotion) return; // reduced motion: ghost demo animation disabled
  ghost.x += (attractTarget.x - ghost.x) * 0.06;
  ghost.y += (attractTarget.y - ghost.y) * 0.06;
  if (Math.hypot(ghost.x - attractTarget.x, ghost.y - attractTarget.y) < 14) {
    attractTarget = pickAttractTarget();
  }
}

// ---------- Render ----------
function drawTarget(x: number, y: number, r: number, color: string): void {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = "#1D0B33"; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.55, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
}
function drawDiamond(x: number, y: number, s: number, color: string): void {
  ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath();
  ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = "#1D0B33"; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, s * 0.3, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
}
function drawDecoy(x: number, y: number, s: number): void {
  ctx.save(); ctx.beginPath(); ctx.rect(x - s, y - s, s * 2, s * 2); ctx.clip();
  ctx.fillStyle = "#fff"; ctx.fillRect(x - s, y - s, s * 2, s * 2);
  ctx.strokeStyle = "#FF3355"; ctx.lineWidth = 7;
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(x + i * 22 - 30, y + s); ctx.lineTo(x + i * 22 + 30, y - s); ctx.stroke(); }
  ctx.restore();
  ctx.lineWidth = 4; ctx.strokeStyle = "#1D0B33"; ctx.strokeRect(x - s, y - s, s * 2, s * 2);
  ctx.fillStyle = "#1D0B33"; ctx.font = "800 22px Chakra Petch, sans-serif"; ctx.textAlign = "center"; ctx.fillText("✕", x, y + 8);
}
function drawCrosshair(): void {
  if (pointer.x < 0 || state === "ATTRACT" || state === "RESULTS") return;
  ctx.strokeStyle = "#FFF6E9"; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(pointer.x, pointer.y, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(pointer.x - 20, pointer.y); ctx.lineTo(pointer.x - 6, pointer.y);
  ctx.moveTo(pointer.x + 6, pointer.y); ctx.lineTo(pointer.x + 20, pointer.y);
  ctx.moveTo(pointer.x, pointer.y - 20); ctx.lineTo(pointer.x, pointer.y - 6);
  ctx.moveTo(pointer.x, pointer.y + 6); ctx.lineTo(pointer.x, pointer.y + 20);
  ctx.stroke();
}
// Champion ghost cursor: a translucent ring with a short trail retracing
// the champion's cursor at the same elapsed trial time, labelled with
// their initials. Booth trials only; reduced motion gets a static ring
// with no trail.
function drawChampionGhost(now: number): void {
  if (sessionMode !== "booth" || !champion?.ghost?.length) return;
  if (!["FLICK", "REACT", "TRACK"].includes(state)) return;
  const t = paceClockSeconds(now);
  const pos = ghostAt(champion.ghost, t);
  if (!pos) return;
  const gx = pos.x * W, gy = pos.y * H;
  ctx.save();
  if (!reducedMotion) {
    ctx.lineCap = "round";
    for (let i = 6; i >= 1; i--) {
      const past = ghostAt(champion.ghost, t - i * 0.15);
      if (!past) continue;
      ctx.beginPath();
      ctx.arc(past.x * W, past.y * H, 16 - i * 1.8, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255,197,61,${0.30 - i * 0.04})`;
      ctx.fill();
    }
  }
  ctx.beginPath(); ctx.arc(gx, gy, 18, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,197,61,0.28)"; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = "rgba(29,11,51,0.65)"; ctx.stroke();
  ctx.beginPath(); ctx.arc(gx, gy, 4, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(29,11,51,0.65)"; ctx.fill();
  // Initials label above the ring.
  ctx.font = "800 13px Chakra Petch, sans-serif"; ctx.textAlign = "center";
  const label = champion.initials;
  const labelW = ctx.measureText(label).width + 16;
  const labelY = Math.max(76, gy - 44);
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath(); ctx.roundRect(gx - labelW / 2, labelY - 14, labelW, 20, 10); ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = "rgba(29,11,51,0.65)"; ctx.stroke();
  ctx.fillStyle = "rgba(29,11,51,0.85)";
  ctx.fillText(label, gx, labelY + 1);
  ctx.restore();
}
function render(now: number): void {
  ctx.clearRect(0, 0, W, H);
  // subtle sky rings backdrop
  ctx.strokeStyle = "rgba(200,245,66,0.10)"; ctx.lineWidth = 2;
  for (let i = 1; i <= 3; i++) { ctx.beginPath(); ctx.arc(W / 2, H / 2 + 30, i * 150, 0, Math.PI * 2); ctx.stroke(); }
  if (state === "ATTRACT") {
    drawTarget(attractTarget.x, attractTarget.y, attractTarget.r, "#00C2FF");
    if (!reducedMotion) {
      const z = attractTextZone();
      const alpha = inZone(ghost.x, ghost.y, z) ? 0.08 : 0.75; // fade out behind the text block
      ctx.beginPath(); ctx.arc(ghost.x, ghost.y, 12, 0, Math.PI * 2); ctx.fillStyle = `rgba(255,246,233,${alpha})`; ctx.fill();
    }
  } else if (state === "FLICK") {
    for (const t of flick.targets) {
      drawTarget(t.x, t.y, t.r, "#00C2FF");
      // Expiry ring: the gold arc drains as the target ages, so the
      // deadline is visible before the target is replaced.
      const remain = Math.max(0, Math.min(1, 1 - (adjNow(now) - t.born) / FLICK_TTL_MS));
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r + 7, -Math.PI / 2, -Math.PI / 2 + remain * Math.PI * 2);
      ctx.strokeStyle = "#FFC53D"; ctx.lineWidth = 5; ctx.stroke();
    }
  } else if (state === "REACT") {
    ctx.font = "800 30px Russo One, Chakra Petch, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#FFF6E9";
    if (react.phase === "hold") ctx.fillText("WAIT…", W / 2, 130);
    else if (react.phase === "signal") { drawDiamond(react.x, react.y, 52, "#FF4D6D"); ctx.fillStyle = "#FFF6E9"; ctx.fillText("CLICK!", react.x, react.y - 78); }
    else if (react.phase === "decoy") { drawDecoy(react.x, react.y, 46); ctx.fillText("DON'T CLICK", react.x, react.y - 78); }
  } else if (state === "TRACK") {
    const orb = orbPos(now);
    ctx.beginPath();
    track.trail.forEach((p, i) => { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.strokeStyle = "rgba(47,230,167,0.5)"; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath(); ctx.arc(orb.x, orb.y, 58, 0, Math.PI * 2); ctx.strokeStyle = "#2FE6A7"; ctx.lineWidth = 4; ctx.stroke();
    ctx.beginPath(); ctx.arc(orb.x, orb.y, 40, 0, Math.PI * 2); ctx.fillStyle = "#2FE6A7"; ctx.fill(); ctx.strokeStyle = "#1D0B33"; ctx.stroke();
  }
  drawChampionGhost(now);
  drawCrosshair();
  // time bar
  const timed: State[] = ["COUNTDOWN", "FLICK", "INTER_FLICK", "REACT", "INTER_REACT", "TRACK"];
  if (timed.includes(state)) {
    const total = state === "COUNTDOWN" ? COUNTDOWN_MS : state.startsWith("INTER") ? INTER_MS : TRIAL_MS;
    $("timebar").style.width = `${Math.max(0, 100 - (elapsedInState(now) / total) * 100)}%`;
    ($("timebar") as HTMLElement).style.background = state.includes("REACT") ? "#FF4D6D" : state === "TRACK" ? "#2FE6A7" : "#00C2FF";
  } else $("timebar").style.width = "100%";
  if (state === "COUNTDOWN") {
    const remain = Math.max(1, Math.ceil((COUNTDOWN_MS - elapsedInState(now)) / (COUNTDOWN_MS / 3)));
    const el = $("countNum"); if (el.textContent !== String(remain)) { el.textContent = String(remain); synth.tick(); if (remain === 1) synth.go(); }
  }
  updateRail();
}

// ---------- Main loop: hard session timing (play segments are fixed-length) ----------
let lastFrame = performance.now();
let lastHeartbeat = 0;
function idleCheck(now: number): void {
  if (state === "ATTRACT" || operatorOpen) return;
  const idle = now - lastActivity;
  if (state === "RESULTS") {
    if (!savedThisSession && !initialsSkipped && idle >= INITIALS_MS) {
      // Auto-skip initials: the score is NOT saved, exactly like pressing Skip.
      initialsSkipped = true;
      ($("initials") as HTMLInputElement).disabled = true;
      ($("saveBtn") as HTMLButtonElement).disabled = true;
      $("rankLine").textContent = "Initials skipped — score not saved.";
    }
    if (idle >= RESULTS_RETURN_MS) resetSession();
    return;
  }
  if (idle >= IDLE_MS) resetSession();
}
function loop(now: number): void {
  const dt = Math.min(50, now - lastFrame); lastFrame = now;
  try {
    if (now - lastHeartbeat > 5000) {
      lastHeartbeat = now; publish("heartbeat");
      // Midnight rollover while the booth machine stays on: archive
      // yesterday's top 3, start today's board empty, refresh both views.
      if (ensureRollover()) { renderTop3(); if (state === "ATTRACT") refreshChampion(); publish("board-updated", {}); }
    }
    if (paused) {
      // Frozen: render the frozen frame only. Trial timers use the adjusted
      // clock, so nothing advances while paused.
      if (now - pauseAt >= PAUSE_QUIT_MS) { paused = false; resetSession(); }
      else render(now);
      requestAnimationFrame(loop);
      return;
    }
    idleCheck(now);
    if (state === "ATTRACT") updateAttract(now);
    else if (state === "COUNTDOWN" && elapsedInState(now) >= COUNTDOWN_MS) {
      showOverlay(null);
      if (sessionMode === "practice") {
        if (practiceTrial === "FLICK") { flick = newFlick(); setState("FLICK", TRIAL_MS); }
        else if (practiceTrial === "REACT") { beginReactTrial(now); setState("REACT", TRIAL_MS); }
        else { track = newTrack(); setState("TRACK", TRIAL_MS); }
      } else { flick = newFlick(); setState("FLICK", TRIAL_MS); }
    }
    else if (state === "FLICK") { updateFlick(now, dt); if (elapsedInState(now) >= TRIAL_MS) finishTrial(now); }
    else if (state === "INTER_FLICK" && elapsedInState(now) >= INTER_MS) { showOverlay(null); beginReactTrial(now); setState("REACT", TRIAL_MS); }
    else if (state === "REACT") { updateReact(now); if (elapsedInState(now) >= TRIAL_MS) finishTrial(now); }
    else if (state === "INTER_REACT" && elapsedInState(now) >= INTER_MS) { showOverlay(null); track = newTrack(); setState("TRACK", TRIAL_MS); }
    else if (state === "TRACK") { updateTrack(now, dt); if (elapsedInState(now) >= TRIAL_MS) finishTrial(now); }
    // Champion pace sampling, ~4/s during booth trials (practice never
    // records). Samples are (elapsed trial seconds, live composite estimate
    // including the live FLICK score).
    if (sessionMode === "booth" && ["FLICK", "REACT", "TRACK"].includes(state) && now - lastPaceSampleAt >= 250) {
      lastPaceSampleAt = now;
      recordPaceSample(now);
    }
    // Champion ghost cursor sampling, about 10/s during booth trials
    // (practice never records). Normalized positions, capped in
    // recordGhostSample.
    if (sessionMode === "booth" && ["FLICK", "REACT", "TRACK"].includes(state) && now - lastGhostSampleAt >= 100) {
      lastGhostSampleAt = now;
      recordGhostSample(now);
    }
    // Live score to the display view, throttled to ~4/s, trials only.
    // Includes the champion pace delta so Now Playing can show the race.
    if (["FLICK", "REACT", "TRACK"].includes(state) && now - lastLivePublish > 250) {
      lastLivePublish = now;
      const live = sessionMode === "practice"
        ? (state === "FLICK" ? scoreFlick(flickMetrics()) : state === "REACT" ? liveReactScore() : liveTrackScore())
        : Math.min(999, liveCompositeEstimate());
      const delta = currentPaceDelta(now);
      publish("live-score", {
        trial: state,
        composite: live,
        paceDelta: delta,
        paceInitials: champion && delta !== null ? champion.initials : undefined,
        paceIsYesterday: champion && delta !== null ? champion.isYesterday : undefined,
      });
    }
    render(now);
  } catch (err) {
    console.error("Session error, resetting to attract:", err);
    resetSession();
  }
  requestAnimationFrame(loop);
}
applySettings();
renderChallengeBanner();
resetSession();
requestAnimationFrame(loop);

// QA / debug handle (testing only, harmless in production)
(window as unknown as { __PULSE__: unknown }).__PULSE__ = {
  getState: () => state,
  getScores: () => ({ ...scores }),
  getFlickTargets: () => flick.targets.map((t) => ({ x: t.x, y: t.y, r: t.r, expiresInMs: Math.max(0, FLICK_TTL_MS - (adjNow() - t.born)) })),
  getHudRects: () => hudRects(),
  getRunEvents: () => ({
    flickMisses: [...runEvents.flickMisses],
    reactFaults: [...runEvents.reactFaults],
    trackDropouts: [...runEvents.trackDropouts],
  }),
  getCoachAdvice: () => lastCoachAdvice,
  getFlickMetrics: () => flickMetrics(),
  getReactState: () => ({ phase: react.phase, x: react.x, y: react.y, faults: react.faults, rounds: react.rounds }),
  getMode: () => sessionMode,
  isPaused: () => paused,
  getTrialRemainingMs: () => Math.max(0, TRIAL_MS - elapsedInState(performance.now())),
  getAttractTarget: () => ({ ...attractTarget }),
  getTextZone: () => attractTextZone(),
  getSettings: () => ({ ...settings, reducedMotionEffective: reducedMotion }),
  getTrackOrb: () => orbPos(performance.now()),
  getLastCopyText: () => lastCopyText,
  getLastCsvText: () => lastCsvText,
  getChampion: () => champion,
  getPaceSamples: () => paceSamples.map((s) => ({ ...s })),
  getGhostSamples: () => ghostSamples.map((s) => ({ ...s })),
  getChampionGhostPos: () => {
    if (!champion?.ghost?.length) return null;
    const pos = ghostAt(champion.ghost, paceClockSeconds(performance.now()));
    return pos ? { x: pos.x * W, y: pos.y * H, fx: pos.x, fy: pos.y } : null;
  },
  getChallenge: () => challenge,
  getLastChallengeLink: () => lastChallengeLink,
  getPaceDelta: () => currentPaceDelta(performance.now()),
  getArchive: () => loadArchive(),
  qaSetToday: (d: string | null) => { setTodayOverrideForTest(d); if (ensureRollover()) { renderTop3(); refreshChampion(); publish("board-updated", {}); } },
  isDebug: DEBUG,
  start: () => startSession(),
  reset: () => resetSession(),
  pause: () => pauseGame(),
  resume: () => resumeGame(),
};
} // end mainGame
