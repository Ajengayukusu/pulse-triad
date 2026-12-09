# AI Showcase — How Pulse Triad Was Built with JetBrains Tooling

*Draft for the "Best AI-Powered Workflow Story" bonus prize, Cloud9 x JetBrains:
Sky's The Limit Hackathon 2026. This document is written honestly: it only
describes tooling use that has actually happened so far, and it marks clearly
where notes from a real Junie / JetBrains Air session still have to be added
before submission.*

## The build in one paragraph

Pulse Triad is a 90-second booth mini game (three 30-second trials — FLICK,
REACT, TRACK — ending in a graded skill profile and a spot on a local, offline
leaderboard with a second-monitor display view). It is built solo as a
TypeScript + HTML5 Canvas + Vite project, structured from day one as a
JetBrains WebStorm project: the `.idea` folder is part of the project and
ships in the repository, so anyone can open the repo in WebStorm and run it
with the same run configurations used during development.

## What is verifiably true today

### WebStorm project structure (committed, not reconstructed)

- `.idea/pulse-triad.iml` defines the project as a WebStorm `WEB_MODULE`,
  with `node_modules` and `dist` excluded from indexing.
- `.idea/misc.xml` sets the JavaScript language level to ES2020.
- `.idea/workspace.xml` carries the two npm run configurations used
  throughout the build: **"dev (Vite)"** (`npm run dev`) and
  **"build (Vite)"** (`npm run build`, which runs `tsc` in strict mode and
  then the Vite production build).
- TypeScript runs with `"strict": true`; the production build fails on any
  type error, and every QA phase in this project started from a green
  `npm run build`.

### How the game was structured

The codebase is deliberately split so the scoring rules can be verified
independently of the game loop:

- `src/scoring.ts` — pure functions only: per-trial scoring, grades, titles,
  and the weakest-skill verdict. The leaderboard display view imports the
  same module and recomputes every entry's composite from its per-trial
  scores before showing it, so a tampered localStorage entry is silently
  dropped from the board.
- `src/store.ts` — all localStorage state (today's top-10 board, the
  yesterday's-top-3 archive with a write-once midnight rollover, personal
  best, operator stats), corruption-tolerant by design.
- `src/main.ts` — a single session state machine
  (ATTRACT → COUNTDOWN → FLICK → REACT → TRACK → RESULTS) with one
  `resetSession()` path used by every exit route, so a booth machine can
  never carry half a session into the next player.
- `src/sync.ts` + `src/display.ts` — the second-monitor leaderboard,
  synchronised between tabs with BroadcastChannel and a localStorage
  `storage`-event fallback. No server, no network: it works fully offline.
- `src/audio.ts` — every sound is synthesized live with the Web Audio API;
  there are no audio files in the project.

### How it was tested (the QA workflow)

Every phase was verified with a readback audit: the built artifact
(`dist/`, served locally) was driven with Playwright and every claim was
read back from the live page state, the DOM, or localStorage — never from
an action's success message. A clearly marked `?debug=1` testing mode
shortens the timed segments so the full loop can be exercised in seconds,
and a `window.__PULSE__` QA handle exposes the state machine for tests.

- **Phase 1** — core loop, scoring, results, initials save (verified in
  localStorage), Run It Back / Skip / Done resets, mobile viewport.
- **Phase 2** — second-monitor display sync without reload, LIVE heartbeat,
  pause with a frozen clock, Practice Mode isolation (byte-identical board
  before/after), reduced-motion persistence and `prefers-reduced-motion`,
  operator view, initials auto-skip.
- **Phase 3** — midnight rollover: the previous day's top 3 is archived
  once and shown on the display as "YESTERDAY'S TOP 3"; the operator
  "Copy results as text" export, read back from the actual clipboard;
  a 100-session automated soak test (`scripts/soak.py`) asserting zero
  page errors, a clean return to ATTRACT after every session, and a
  leaderboard that never duplicates a session; and a difficulty-tuning
  pass (`scripts/tuning.py`) that plays full-length sessions with
  programmatic average and strong player profiles to confirm the grades
  land where the design says they should.

## Junie / JetBrains Air — TO BE COMPLETED FROM A REAL SESSION

> **PLACEHOLDER — DO NOT SUBMIT AS IS.**
> No Junie or JetBrains Air session has been run on this project yet, and
> this section must not claim otherwise. Before submission, Ajeng will run
> at least one real, bounded Junie task and one real Air multi-file session
> on this codebase, and the notes below will be replaced with what actually
> happened: the task given, what the tool produced, what was accepted,
> what was rejected and why, and the test result that proved the outcome.
>
> Planned candidate tasks (to be replaced by the real log):
> - [ ] Junie: ______________________________________________
> - [ ] Junie outcome (accepted / edited / rejected + reason): __________
> - [ ] Air multi-file session: ______________________________________
> - [ ] Air outcome (files touched, diff review result): ________________

## What AI did not do

The game design (the three-skill profile, the 90-second format, the booth
operations layer), the scoring thresholds, and the difficulty tuning
decisions are the developer's. Tooling accelerated implementation and
verification; it did not design the game.
