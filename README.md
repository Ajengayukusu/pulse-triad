# Pulse Triad

[![CI](https://github.com/Ajengayukusu/pulse-triad/actions/workflows/ci.yml/badge.svg)](https://github.com/Ajengayukusu/pulse-triad/actions/workflows/ci.yml)

![Pulse Triad cover](cover.png)

**Live demo: https://ajengayukusu.github.io/pulse-triad/** — open `#/display` on the same page for the second-monitor leaderboard view.

**Demo video (1:04): https://youtu.be/aDikd8wFGSg**

A 90-second booth mini game for the Cloud9 x JetBrains: Sky's The Limit Hackathon 2026, Category 3 (Event Mini Game).

Ninety seconds. Three skills. One grade. Pulse Triad tests the three skills every FPS player actually uses — flick aim, reaction, and tracking — in three 30-second trials, then hands the player a graded skill profile and a spot on a local, offline leaderboard.

Built with JetBrains WebStorm (the `.idea` project folder is committed), TypeScript, HTML5 Canvas and Vite. The floodlit arena presentation (living aurora, hero triad ring, glass panels) is pure CSS and Canvas. All sound, background music included, is synthesized live with the Web Audio API and starts on the first tap; there are no audio files.

## Run it

```bash
npm install
npm run dev      # development server (WebStorm run configuration: "dev (Vite)")
npm run build    # production build into dist/
npm run preview  # serve the production build
npm test         # Vitest unit suite (158 tests)
```

Open the page, click **CLICK TO PLAY** (or click anywhere, or press Enter). Gameplay is mouse-only. Sound can be toggled with the SOUND ON/OFF button in the top rail.

**Pause:** Esc or P during a trial freezes the clock (resume / quit overlay). A session left paused for 10 seconds quits to attract on its own.

**Practice:** the PRACTICE entry on the attract screen runs any single trial (FLICK / REACT / TRACK). Practice never writes to the leaderboard, never touches your personal best, and never records or saves champion pace or the champion ghost; its results screen shows that trial's score only. Practice also uses a random course seed (below), so it never reveals the ranked course.

**Settings:** the SETTINGS entry on the attract screen toggles reduced motion and sound. Reduced motion is also switched on automatically when the browser reports `prefers-reduced-motion`; it disables the attract ghost animation, the TRACK trail, and non-essential transitions. Gameplay timing is unchanged.

**Idle auto-reset:** any non-attract screen left idle for 60 seconds returns to attract with a clean reset. On the results screen, the initials entry auto-skips after 15 seconds idle (score not saved) and the screen returns to attract after 30 seconds idle.

## Result card (take-home PNG + QR)

The results screen has a **RESULT CARD** button: it renders a shareable PNG card on-device (composite, grade, title, per-trial breakdown with grades, date) with a QR code carrying the player's challenge link (below), so scanning it opens the game with a score to beat. It then opens the native share sheet where available or downloads the PNG. QR generation is bundled into the build, with no network and no external API, so it works at an offline booth.

## Seeded daily fair course

Every booth session on the same local calendar day is the same course. At session start the course RNGs reset from today's date (mulberry32 streams seeded `YYYY-MM-DD:FLICK` and `YYYY-MM-DD:REACT`, in `src/pace.ts`), so every player that day faces the same sequence of FLICK spawn positions and the same REACT hold durations, signal positions and decoy rolls. FLICK and REACT use separate streams, so how many targets you hit in FLICK can never shift the REACT course you get. The attract screen says it plainly: "Same seeded course for every player today." A new day means a new course. Practice sessions use a random seed instead, so warming up never reveals the ranked course. (Positions are fractions of the arena, so the sequence is the same on any screen size; the absolute pixel coordinates scale with the display.)

## Champion Pace Race

The day's #1 is not just a number on the board, it is a pace to race live. During a booth session the live composite estimate (finished trials plus the current trial scored live, including a live FLICK score during FLICK) is sampled about 4 times per second against elapsed trial seconds. If the saved score ranks #1, those samples are stored as the champion pace. The next players see a live delta chip in the top rail (`+24 vs AAA` / `-11 vs AAA`), the attract screen invites them to "RACE TODAY'S CHAMPION — AAA 812", the results screen calls the finish (beat / behind / dead even), and the leaderboard display's NOW PLAYING strip carries the same delta. If nobody has set a pace today yet, yesterday's champion pace is raced instead, labelled as yesterday's everywhere it appears; a pace older than yesterday is not raced. Clearing today's leaderboard also clears the champion pace. Practice never records or saves pace, and a pace is only stored when a #1 score is actually saved, so beating the champion without saving leaves their pace in place.

## Champion Ghost Cursor

- The champion is also a cursor to chase. During a booth session the cursor position is recorded about 10 times per second as fractions of the playfield, on the same 0 to 90 trial clock as the pace samples, with a hard cap on the sample count.
- When a saved score ranks #1, the ghost samples are stored with the champion pace. Later players racing that champion see a translucent gold ghost ring with a short trail and the champion's initials, retracing the champion's cursor live through FLICK, REACT and TRACK.
- Positions are fractions, so the ghost replays at the same relative spot on any screen size. Reduced motion shows a static ring with no trail. Practice never records or saves the ghost, and a champion pace saved without ghost samples still races as pace only.

## Shareable Challenge Link

- The results screen has a **COPY CHALLENGE LINK** button. It copies a link such as `https://ajengayukusu.github.io/pulse-triad/#/challenge/AAA-812-2026-12-19-k7`, carrying the player's initials, composite and date plus a short checksum, and the result card QR code points to the same link.
- Opening a challenge link shows a **BEAT AAA 812** banner on the attract screen, the live chip in the top rail tracks the finish-line target during the trials, and the results screen calls the finish: challenge beaten, missed, or dead even.
- Editing the initials, score or date in a copied link breaks the checksum and the link is rejected, so a shared score cannot be quietly inflated. Malformed links and impossible dates are rejected too, and the `#/display` leaderboard route is unaffected.

## Counterfactual coach: ONE CHANGE

The results screen does not just grade the run, it replays it. During a booth session the game records the concrete moments that cost points: FLICK targets that were missed, expired unhit, or still standing at the buzzer; REACT fault clicks (early, decoy, too-fast); and TRACK dropout segments where the cursor left the orb after holding it. On the results screen a bounded, deterministic search (`src/coach.ts`) tries single changes to that recorded run (one missed target hit, one fault removed, one dropout recovered, capped at 2.5 seconds of one segment), rescores each candidate with the real scoring functions, and shows the single change worth the most points:

> ONE CHANGE: hit that one FLICK target at 0:07 and you score +14, beating today's champion by 6.

The ending adapts honestly to the situation: beating, matching, or closing on today's (or yesterday's) champion; beating or closing on a personal best when there is no champion to chase; stretching the lead when the player just saved a #1. If no single recorded moment is worth at least 5 points, no coach line is shown and the weakest-skill verdict stands alone. Model limits, stated plainly: this is a scoring-model counterfactual. Every other metric is held fixed, a converted FLICK hit is assumed to land at the player's own average time-to-hit, and a recovered dropout keeps the measured smoothness unchanged. In a real rerun, hitting a target earlier would shift later spawns; the coach prices the moment, it does not simulate the rerun.

FLICK targets also expire: a target not hit within 4 seconds is replaced (the gold ring around it drains as the deadline approaches, and the streak resets), so no single spawn can stall the trial. Spawn placement is HUD-safe by construction: targets are placed clear of the top rail and the profile chip rail on every seeded course and screen size, with regression tests sweeping 180 seeded dates across five viewports (`src/spawn.ts`).

## Offline booth (PWA), kiosk mode

Production builds register a service worker (`public/sw.js`, scoped to the app base URL) with a web app manifest and 192/512 icons, so the game can be installed and, after the first successful load, runs fully offline: navigations are network-first with a cached-page fallback, same-origin assets are cache-first, and old cache versions are cleaned up on update. Honest limit: the very first load still needs network. Fonts are self-hosted in `public/fonts` (Russo One and Chakra Petch) and cached same-origin by the service worker, so offline typography is identical. The operator view's **KIOSK MODE** button requests fullscreen plus a screen wake lock (both feature-detected; toggling off, or leaving fullscreen, releases the wake lock), and the leaderboard display has its own fullscreen button.

## Tests

`npm test` runs the Vitest unit suite: **158 tests, all passing**, covering scoring (per-trial 0-333, composite 0-999 cap, grade boundaries, titles, weakest-skill verdict, median), the session state machine (booth trial order, interstitials, practice routing), the practice zero-write contract, leaderboard behavior (top-10 cap, duplicate-session guard, corrupt-storage tolerance, text and CSV export with RFC 4180 quoting), daily rollover with the Yesterday's Top 3 archive (written exactly once, clock-backwards safe), the seeded course RNG (determinism, date seeds, FLICK/REACT stream independence), champion pace (interpolation, delta, save/load, yesterday fallback across month/year boundaries, clear-with-board, rollover keeps yesterday's pace), the champion ghost cursor (interpolation, clamping, sorted and junk-filtered storage, pace-only backward compatibility), challenge links (round-trip, checksum tamper rejection, malformed and impossible-date rejection, verdict), the operator PIN hash, personal best, operator counters, settings persistence, HUD-safe spawn placement (180 seeded dates x five viewports, plus target expiry), the counterfactual coach (candidate search, bounded dropout recovery, champion/personal-best wording), the scoring calibration simulation below, and the display NOW PLAYING watchdog. The pure flow logic lives in `src/session.ts` and the course/pace math in `src/pace.ts`, so both are testable without a DOM.

## Leaderboard display (second monitor)

Open `#/display` in a second tab of the same browser and drag it to the second monitor (it has a fullscreen button for that monitor). It shows today's top 10 in large type, a LIVE indicator while the game tab is open, and a NOW PLAYING strip during a session, including the live champion-pace delta (for example `NOW PLAYING — FLICK · SCORE 123 · +24 vs AAA`). NOW PLAYING clears the moment the session reaches its results screen, and a watchdog clears it if live scores stop arriving (for example if the game tab is closed mid-session), so the board never claims a finished run is still playing. Under the board it shows a **YESTERDAY'S TOP 3** line: when a new day starts, the previous day's top 3 is archived automatically (written once, at the midnight rollover) and today's board starts empty. When the game tab saves a score, the display updates on its own — no reload, no network. Sync uses BroadcastChannel with a localStorage `storage`-event fallback, so it works fully offline on one machine. Entries whose composite does not recompute from their per-trial scores are not shown.

## Operator view

Press **Shift+O** anywhere (Esc or Shift+O closes it). It shows sessions started today, scores saved today, leaderboard size, and the current state, with buttons to copy today's results as plain text (for posting scores at day end), **download today's board as CSV**, toggle **kiosk mode** (fullscreen + wake lock), clear today's leaderboard (two-step confirm; also clears the champion pace), toggle booth lock (hides the Practice and Settings entries on the attract screen), and open the leaderboard display.

An **optional operator PIN** (4-12 digits) can be set or changed in the operator panel. When set, Shift+O shows a PIN entry before any stats or actions, and the panel relocks every time it closes. The PIN is stored only as a hash (cyrb53) on this machine. Honest limit: it is a deterrent against casual players opening the panel, not real security; anyone with access to the browser's storage or devtools can remove it, so do not reuse a PIN that protects anything else.

Testing aid: appending `?debug=1` to the URL shortens every timed segment (countdown, trials, interstitials) so the full loop can be exercised in seconds. Debug mode is for testing only and is never used for real scores at an event.

## How a session works

1. **Attract** — the game plays itself with a ghost cursor. One click starts.
2. **Countdown** — 3 seconds.
3. **FLICK (30 s)** — click circular targets as they spawn. Targets shrink from 64 px to 44 px across the trial; in the final quarter, two targets are live at once. A target not hit within 4 seconds expires and is replaced (watch the gold ring drain), and targets never spawn under the HUD rails.
4. **REACT (30 s)** — wait during the hold state, click the pink ringed diamond the instant it appears. Clicking early, or clicking a striped decoy square, is a fault. Reaction is timed from the rendered signal frame; reactions under 80 ms count as faults.
5. **TRACK (30 s)** — keep the cursor inside the moving double-ring orb. No clicking.
6. **Results** — per-trial scores, grades, a weakest-skill verdict, the ONE CHANGE counterfactual coach line (above), and an optional 3-letter initials entry (skippable) that saves the score to today's local leaderboard. **RUN IT BACK** starts a new session; **DONE** returns to attract with a full clean reset.

Play time is exactly 90 seconds (3 x 30 s), enforced by a hard session timer in the session state machine.

## Scoring (transparent, fixed thresholds)

Each trial scores 0–333; the composite is 0–999.

| Trial | Formula |
|---|---|
| FLICK | 50% hits (capped at 20) + 30% accuracy + 20% speed (average time-to-hit, 650 ms = 0, 250 ms = full) |
| REACT | Speed from median reaction time (480 ms = 0, 190 ms = full), minus 7% of the scale per fault |
| TRACK | 80% time-on-target % + 20% smoothness (1.35 − cursor path length ÷ orb path length, clamped) |

**Difficulty tuning (Phase 3, from `scripts/tuning.py` profile data).** Full-length sessions were played by two programmatic profiles — an average player (~340 ms reactions, loose tracking) and a strong player (~195 ms reactions, tight tracking). Before tuning, the average profile scored 402–407 (grade D) and even the strong profile's TRACK capped at 165/333 (C): the REACT zero point graded a normal 340 ms median as D, the TRACK smoothness baseline (1.15) measured ~0.1 even for near-perfect tracking because frame-sampled cursor paths run ~1.07× the orb path, and the orb speed ramp (+60%) held a 20 ms-lag tracker to 60% on-target. Three constants changed, nothing else: REACT zero point 450 → 480 ms (scale 270 → 290 ms), TRACK smoothness baseline 1.15 → 1.35, orb speed ramp +60% → +45%. After tuning: average profile 450 (grade C — FLICK B, REACT C, TRACK D) in its clean run, strong profile 841–846 (grade A — FLICK S, REACT S, TRACK C with smoothness now measuring 0.27–0.30). TRACK's A/S bands are deliberately left for elite human tracking: the tuning bot samples the orb at ~20 ms intervals and is not the ceiling of human play, so softening TRACK further on bot data alone would overfit. The tuning runs are reproducible with `scripts/tuning.py`.

**Calibration simulation (synthetic profiles, reproducible).** Four metric-level player profiles are sampled 2,000 times each from a fixed seed (20261220) and pushed through the real scoring functions (`src/simulation.ts`, asserted in `tests/simulation.test.ts`, which prints this table). Assumptions: a masher clicks about 3 times per second blindly (75-105 shots, 2.5% lucky-hit rate, 25-45 REACT faults, cursor jittering near centre); a random clicker takes 20-40 unaimed shots with slow, faulty reactions and a mostly parked cursor; a casual player lands 58-78% of aimed shots at 460-600 ms, reacts at a 310-380 ms median, and holds the orb 38-58% of the trial; a pro lands 82-95% at 290-380 ms, reacts at a 185-225 ms median, and holds the orb 68-86% with smooth tracking. Honest limits: these are synthetic metric profiles, not human playtest data and not a physics simulation; they verify that the scoring separates play styles, nothing more.

| Profile | FLICK mean | REACT mean | TRACK mean | Composite mean | Median | p10 | p90 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Masher | 21.8 | 0.0 | 21.9 | 43.7 | 42 | 24 | 66 |
| Random | 10.8 | 0.0 | 18.7 | 29.5 | 28 | 13 | 47 |
| Casual | 195.9 | 143.8 | 140.1 | 479.8 | 479 | 431 | 529 |
| Pro | 307.4 | 311.0 | 234.4 | 852.9 | 853 | 824 | 882 |

Mashing and random clicking both land under 5% of the 999 scale (the masher edges out the random clicker only through sheer shot volume), casual play sits mid-scale, and pro play near the top, with no overlap between the casual and pro bands. The test suite asserts these bounds, so a future scoring change that lets mashing pay off fails CI.

Grades per trial (and for the composite, scaled): S ≥ 90%, A ≥ 75%, B ≥ 60%, C ≥ 45%, D below 45% of the trial maximum.

Raw metrics shown on the results screen: FLICK hits / accuracy / average time-to-hit; REACT median ms / faults; TRACK time-on-target % / smoothness.

## Tooling (JetBrains)

Pulse Triad is developed as a **JetBrains WebStorm** project, and the evidence is in the repo rather than in a claim:

- The committed `.idea/` folder defines the WebStorm project: `pulse-triad.iml` (a `WEB_MODULE` with `node_modules` and `dist` excluded), `misc.xml` (JavaScript language level ES2020), and `workspace.xml` with the two npm run configurations used during development — **"dev (Vite)"** and **"build (Vite)"**. Open the repo in WebStorm and both are ready to run.
- The build gate is WebStorm-friendly and strict: `npm run build` runs the TypeScript compiler with `"strict": true` before the Vite production build, so a type error fails the build.
- The codebase is organised for IDE navigation and safe refactoring: scoring is isolated in one pure module (`src/scoring.ts`) shared by the game and the leaderboard display, all persistence lives in `src/store.ts`, and the session flow is a single state machine in `src/main.ts`.
- Verification is scripted and repeatable: `scripts/soak.py` (100-session soak test), `scripts/tuning.py` (difficulty profiles), and `scripts/make_cover.py` (cover image) all drive the built game with Playwright and read results back from the page and localStorage.
- On 10 Dec 2026 the project was opened and indexed in a real WebStorm 2026.3.1 session (official Linux build, checksum-verified). That session caught a real defect: the hand-written `.idea/pulse-triad.iml` declared its content root one directory too high (`$MODULE_DIR$/..`); it is fixed to `$MODULE_DIR$`, and a relaunched WebStorm shows the game project root with `dist` and `node_modules` correctly excluded. Later on 10 Dec 2026 WebStorm was activated with the developer's All Products Pack subscription (JetBrains Account sign-in via Continue with Google; Manage Licenses shows the subscription active until 9 Feb 2027), and the committed "build (Vite)" run configuration was run inside the activated IDE successfully.
- Junie CLI (official `@jetbrains/junie`, version 26.9.7) is installed and was run against this project; it stops at "Cannot find authorization" without an API key. Inside the activated IDE, Junie Chat v4231.4.0 was installed through JetBrains Air ("New Session"), selected as the session agent with JetBrains AI as provider under the developer's AI Ultimate subscription, and given a bounded task (review `src/scoring.ts`, one small safe improvement). Every attempt ended with Junie's "A network error interrupted the request to the model provider" from the build VM, so no Junie change is claimed; the honest status log is in `AI_SHOWCASE.md`.
- The full workflow story, including the JetBrains AI tooling sessions, is documented in `AI_SHOWCASE.md`.

## Data

Scores are stored only in the browser's localStorage (`pulsetriad.v1.*` keys): today's top 10, yesterday's top 3 archive, the champion pace samples and champion ghost cursor samples, a personal best, settings (sound, reduced motion, booth lock), operator stats (sessions / scores saved today), and the optional operator PIN hash. Nothing is sent anywhere.

## Project layout

- `src/main.ts` — session state machine, arena rendering, the three trials, booth flow, pause, idle auto-reset, practice, operator view (CSV export, kiosk mode, PIN gate), service-worker registration
- `src/pace.ts` — seeded daily course RNG (mulberry32 + date seeds), champion-pace interpolation/delta and champion ghost cursor interpolation (pure functions)
- `src/challenge.ts` — shareable challenge link encode/decode with checksum validation (pure functions)
- `src/coach.ts` — counterfactual ONE CHANGE coach: recorded run moments, bounded single-change search over the real scoring functions (pure functions)
- `src/spawn.ts` — HUD-safe target placement and FLICK target expiry (pure functions)
- `src/simulation.ts` — deterministic scoring calibration simulation over synthetic player profiles
- `public/sw.js`, `public/manifest.webmanifest`, `public/icons/` — offline PWA shell (network-first navigation, cache-first assets, versioned cleanup)
- `src/scoring.ts` — shared scoring, grades, titles, weakest-skill verdict (pure functions)
- `src/store.ts` — localStorage leaderboard, yesterday's top 3 archive (midnight rollover), champion pace storage, CSV export, operator PIN hash, personal best, operator stats
- `scripts/` — Playwright QA and asset scripts: `soak.py` (100-session soak), `tuning.py` (difficulty profiles), `make_cover.py` + `cover.html` (cover image)
- `src/audio.ts` — WebAudio synth (hit, fault, countdown, signal, results sting)
- `src/settings.ts` — persisted settings and reduced-motion resolution
- `src/sync.ts` — BroadcastChannel + storage-event sync between the game and display tabs
- `src/display.ts` — the `#/display` second-monitor leaderboard view
- `.idea/` — WebStorm project and run configurations
