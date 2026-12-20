# AI Showcase — How Pulse Triad Was Built with JetBrains Tooling

"Best AI-Powered Workflow Story" bonus entry, Cloud9 x JetBrains:
Sky's The Limit Hackathon 2026. This document is written honestly: it only
describes tooling use that has actually happened. The WebStorm workflow is
complete and backed by real sessions. The one part still outstanding is a
completed Junie / JetBrains Air agent task: sessions were started on
10 Dec 2026 after activation, but Junie's model provider was unreachable
from the build VM on every attempt (full log below). On 12 Dec 2026 the
Junie CLI route was retried with a real CLI token: authentication
succeeded, but the task run still failed to reach the model provider
("Connection failed. Check the network connection"). No Junie completion
is claimed anywhere in this document.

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

## Junie / JetBrains Air — session started 10 Dec 2026; model provider unreachable from the build VM

> **STATUS MARKER — a Junie task inside a JetBrains Air session was started
> for real on 10 Dec 2026, but it did not complete: Junie repeatedly
> reported "A network error interrupted the request to the model provider."
> No files were changed by Junie. This section must not be submitted as a
> completed Junie/Air story until a task actually finishes.**

What was actually done on 10 Dec 2026, in order:

- **Junie CLI is installed and runs.** The official `@jetbrains/junie`
  package was installed from JetBrains' npm channel; `junie --version`
  reports "Junie version: 26.9.7". Pointed at this project with a
  read-only task, it stopped with: *"Cannot find authorization. Please
  authenticate before running Junie."*
- **WebStorm was activated** with the developer's All Products Pack
  subscription (JetBrains Account sign-in via Continue with Google,
  Toolbox agreement accepted; Manage Licenses shows WebStorm issued to
  the developer, active until 9 Feb 2027). The committed "build (Vite)"
  run configuration was run inside the activated IDE successfully.
- **Junie was installed inside the IDE through JetBrains Air.** From
  Air's "New Session" / Agents panel, Junie Chat v4231.4.0 was installed
  (ACP registry download, verified in the IDE log), selected as the
  session agent, with JetBrains AI chosen as the AI provider under the
  signed-in JetBrains Account (AI Ultimate subscription).
- **A bounded task was given in that Air session:** review
  `src/scoring.ts` for edge cases and apply exactly one small, safe
  improvement, without changing scoring behavior or thresholds and
  without modifying any other file, then summarize the change. The task
  was retried three more times in the same session. Every attempt ended
  with Junie's own message: *"A network error interrupted the request
  to the model provider. Try again."* The build VM's network path to
  the model provider is the blocker; the account, license, credits, and
  session setup all verified working. `git status` after the session
  shows no source changes from Junie, and `npm run build` still passes.
- **Re-activation and a second session attempt, late on 10 Dec 2026.**
  After VM resets wiped the IDE sign-in, WebStorm was re-activated
  (Continue with Google sign-in, All Products Pack selected and
  activated; Manage Licenses again shows WebStorm issued to the
  developer, active until 9 Feb 2027) with the IDE configuration
  persisted in the workspace so the activation survives resets. A new
  Air session was started, Junie was installed via "Accept and Install",
  JetBrains AI Ultimate was selected as the provider workspace, and the
  same bounded `src/scoring.ts` task was given again. It was attempted
  with three different models (GPT-6.1 Terra, Claude Sonnet 5.5, and
  Gemini 4 Carbon); the GPT attempt hung on a pending network approval
  and was interrupted, and the Claude and Gemini attempts ended with
  the same model-provider network error / indefinite wait. No files
  were changed by Junie in this session either.

- **Junie CLI retry with a real token, 12 Dec 2026.** A Junie CLI token
  was created on the developer's JetBrains account (sign-in via Continue
  with Google at junie.jetbrains.com) and the CLI authenticated
  successfully ("Authenticated successfully") — so account, license, and
  CLI authorization are all verified working. The task run then failed
  with *"Connection failed. Check the network connection"* /
  *"Failed to build 'issue.md.junie_standalone'"*, twice, including once
  with explicit Java proxy system properties set. The conclusion is
  unchanged: the model-provider route from this VM remains blocked, and
  no Junie task has completed.

> Session log (to be filled from a completed session, then this marker
> comes off):
> - [x] Junie task given: review `src/scoring.ts`, one small safe
>   improvement, no behavior/threshold changes (10 Dec 2026, in Air)
> - [ ] Junie outcome: BLOCKED — model provider network error on every
>   attempt; no files changed
> - [x] Air session: "New Session" in WebStorm, Junie agent, JetBrains
>   AI provider (10 Dec 2026)
> - [ ] Air outcome: session infrastructure verified; task completion
>   still pending a working model-provider route

## Verification workflow (12 Dec 2026 upgrade)

After a championship audit against the published Category 3 field, the
project gained the verification layer its rivals already had:

- **158 Vitest unit tests, all passing** (`npm test`): scoring boundaries
  (per-trial 0-333, composite 0-999 cap, grade thresholds), the session
  state machine extracted into `src/session.ts`, the practice-mode
  zero-write contract, leaderboard top-10 and duplicate-session guard,
  daily rollover with the Yesterday's Top 3 archive, and settings
  persistence.
- **Take-home result card**: the results screen renders a shareable PNG
  (composite, grade, per-trial breakdown, date) with a QR code back to the
  demo, generated entirely on-device with the QR library bundled into the
  build — no network, booth-offline safe. Verified end to end in a
  scripted browser session (download captured, card inspected visually,
  zero page errors), then deployed to the live demo.

## What AI did not do

The game design (the three-skill profile, the 90-second format, the booth
operations layer), the scoring thresholds, and the difficulty tuning
decisions are the developer's. Tooling accelerated implementation and
verification; it did not design the game.
