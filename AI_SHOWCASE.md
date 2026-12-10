# AI Showcase — How Pulse Triad Was Built with JetBrains Tooling

*Draft for the "Best AI-Powered Workflow Story" bonus prize, Cloud9 x JetBrains:
Sky's The Limit Hackathon 2026. This document is written honestly: it only
describes tooling use that has actually happened, and it marks clearly the one
part that is still pending — a Junie / JetBrains Air agent session, which is
waiting on a JetBrains Account sign-in (see that section below). The WebStorm
section is complete and backed by a real session run on 10 Dec 2026.*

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

### Opened and indexed in a real WebStorm session (10 Dec 2026)

On 10 Dec 2026 the project was opened for the first time in an actual
WebStorm IDE: the official WebStorm 2026.3.1 Linux build (downloaded from
jetbrains.com, SHA-256 verified against JetBrains' published checksum) was
installed in a Linux VM and run under a virtual display. The IDE's own log
(`idea.log`) records the project being added to the open-projects list and a
full indexing pass on project open ("Started scanning for indexing of
[project]. Reason: On project open" … "Finished for project. Unindexed files
update took 18516ms"). The committed run configurations were picked up
exactly as committed: the toolbar offered **"build (Vite)"** straight from
`.idea/workspace.xml`, and the Git integration recognised the repository's
`main` branch.

That first real open earned its keep immediately: the project tree showed
the *parent* folder of the game as the content root. The hand-written
`.idea/pulse-triad.iml` had declared its content root as
`file://$MODULE_DIR$/..`, one directory too high, with the `node_modules`
and `dist` excludes pointing at the same wrong level. Nobody had ever
opened the skeleton `.idea` in the IDE, so the error had never been
visible. The module file was fixed to `file://$MODULE_DIR$` (with the
excludes under it), WebStorm was relaunched, and the tree then showed the
game project itself — `src`, `scripts`, `index.html`, `AI_SHOWCASE.md` —
with `dist` and `node_modules` correctly dimmed as excluded, and a fresh
indexing scan ran on open. The fix is part of this repository's history.

One boundary, stated plainly: WebStorm 2026.3 loads and indexes an
unactivated project, but it will not edit or run anything until the license
is activated — closing the activation window raises a "Confirm Exit" dialog
saying "Activate your license to continue using WebStorm." Activation was
**not** completed in this session: it requires signing in with the
JetBrains Account that holds the All Products Pack subscription (redeemed
into Ajeng's account on 10 Dec 2026), and that sign-in is the developer's
own step. The IDE's "Free — Non-commercial use" mode was deliberately not
used as a shortcut: the developer holds a paid license, and this entry
competes for cash prizes. The in-IDE build run is therefore the one
WebStorm action still pending, and it is pending on that sign-in, not on
the project: the same `npm run build` the run configuration wraps is green
from the command line (strict `tsc` + Vite, run again after the `.iml`
fix, producing byte-identical asset hashes to the published demo).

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

## Junie / JetBrains Air — installed and verified present; agent session pending one sign-in

> **STATUS MARKER — the session log at the end of this section is still
> PENDING and must not be submitted as a completed Junie/Air story.**
> Everything above the checklist is verified fact as of 10 Dec 2026; no
> Junie or Air *agent task* has run on this project yet, and this section
> does not claim otherwise.

What was actually done on 10 Dec 2026:

- **Junie CLI is installed and runs.** The official `@jetbrains/junie`
  package was installed from JetBrains' npm channel; `junie --version`
  reports "Junie version: 26.9.7". It was pointed at this project with a
  read-only task ("list the TypeScript files in src and describe each; do
  not modify any files") and stopped before doing anything, with this
  exact answer: *"Cannot find authorization. Please authenticate before
  running Junie."* Junie offers three authentications: an API key
  generated at junie.jetbrains.com/cli after signing in with a JetBrains
  Account, the same key via the `JUNIE_API_KEY` environment variable, or
  a bring-your-own-key provider key. The first two are tied to the
  developer's JetBrains Account (the one holding her AI Ultimate
  subscription), so generating that key is the developer's own sign-in
  step and was not done on her behalf.
- **JetBrains Air is present inside the IDE that ran this project.**
  WebStorm 2026.3.1 bundles the Air plugin: the IDE log's bundled-plugin
  list includes "Air (com.intellij.air, 263.8311.213-linux-x86_64)", the
  toolbar carries Air's "New Session" entry, and the IDE itself surfaced
  an Air notification ("Disable Air plugin…") during the session. Air is
  the layer that runs and supervises agents (Junie among them) inside
  the IDE — and it needs the same JetBrains Account sign-in before an
  agent session can start, so no Air session has been run yet either.
  (A standalone Air desktop app was not used; the in-IDE Air in the
  WebStorm build above is the path this project will take.)

The single step that unblocks both: Ajeng signs in to her JetBrains
Account once — "Log In to JetBrains Account" in WebStorm's activation
panel, and generating a Junie API key at junie.jetbrains.com/cli — after
which the bounded session below can run and be logged here for real.

> Session log (to be filled from the real session, then this marker comes off):
> - [ ] Junie task given: ______________________________________________
> - [ ] Junie outcome (accepted / edited / rejected + reason): __________
> - [ ] Air session: ___________________________________________________
> - [ ] Air outcome (files touched, diff review result): ________________

## What AI did not do

The game design (the three-skill profile, the 90-second format, the booth
operations layer), the scoring thresholds, and the difficulty tuning
decisions are the developer's. Tooling accelerated implementation and
verification; it did not design the game.
