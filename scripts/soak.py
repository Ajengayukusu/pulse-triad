"""100-session soak test for Pulse Triad (the plan's QA Gate 2).

Runs 100 consecutive DEBUG sessions end to end (debug mode shortens trials to
3 s so the loop can be exercised 100 times; the state machine, scoring,
leaderboard writes and reset path are the production code). Session endings
rotate: save + DONE, SKIP, save + RUN IT BACK.

Asserts, per session and overall:
  - zero page errors for the whole run
  - state returns to ATTRACT after every finished session (Run It Back starts
    the next session instead, which the loop then plays)
  - the localStorage board holds exactly min(saves, 10) entries at all times,
    every entry's sessionId is unique, and no session is ever written twice
  - FPS / long-task sanity sampled during play, heap size sampled per block

Usage:
  ~/workspace/tools/pw-venv/bin/python scripts/soak.py [sessions] [out.json]
Serves dist/ itself on :4178. Requires `npm run build` first.
Progress is printed one line per session so a background run can be tailed.
"""
import json
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _driver import PROFILES, board_entries, play_flick, play_react, play_track, state, wait_state  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PORT = 4178
BASE = f"http://127.0.0.1:{PORT}"

FPS_INIT = """() => {
  window.__perf = { frames: 0, longtasks: 0, ltMax: 0 };
  (function count() { window.__perf.frames++; requestAnimationFrame(count); })();
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__perf.longtasks++;
        window.__perf.ltMax = Math.max(window.__perf.ltMax, e.duration);
      }
    }).observe({ entryTypes: ['longtask'] });
  } catch (e) { /* longtask API unavailable: counts stay 0 */ }
}"""


def perf(page):
    return page.evaluate("""() => ({
      frames: window.__perf ? window.__perf.frames : -1,
      longtasks: window.__perf ? window.__perf.longtasks : -1,
      ltMax: window.__perf ? window.__perf.ltMax : -1,
      heap: (performance.memory ? performance.memory.usedJSHeapSize : -1)
    })""")


def main():
    total_sessions = int(sys.argv[1]) if len(sys.argv) > 1 else 100
    out_path = sys.argv[2] if len(sys.argv) > 2 else None
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(PORT), "--directory", str(ROOT / "dist")],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.0)
    failures = []
    saves = 0
    seen_ids = set()
    fps_blocks = []
    heap_blocks = []
    started_via_runback = False
    t_start = time.time()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(BASE + "/?debug=1")
            page.evaluate(FPS_INIT)
            prof = PROFILES["soak"]
            import random
            rng = random.Random(42)
            block_t0 = time.time()
            block_p0 = perf(page)
            for i in range(1, total_sessions + 1):
                if not started_via_runback:
                    if state(page) != "ATTRACT":
                        failures.append(f"session {i}: expected ATTRACT before start, got {state(page)}")
                        break
                    page.click("#startBtn")
                started_via_runback = False
                wait_state(page, "FLICK", timeout=15)
                play_flick(page, prof, rng)
                wait_state(page, "REACT", timeout=15)
                play_react(page, prof, rng)
                wait_state(page, "TRACK", timeout=15)
                play_track(page, prof, rng)
                wait_state(page, "RESULTS", timeout=20)

                mode = i % 3
                if mode == 1:
                    page.fill("#initials", "SOA")
                    page.click("#saveBtn")
                    page.wait_for_function("() => document.getElementById('saveBtn').disabled")
                    saves += 1
                    entries = board_entries(page)
                    ids = [e["sessionId"] for e in entries]
                    if len(ids) != len(set(ids)):
                        failures.append(f"session {i}: duplicate sessionId on board: {ids}")
                    new_ids = set(ids) - seen_ids
                    if len(new_ids) > 1:
                        failures.append(f"session {i}: one save added {len(new_ids)} entries")
                    seen_ids |= set(ids)
                    expected = min(saves, 10)
                    if len(entries) != expected:
                        failures.append(f"session {i}: board holds {len(entries)} entries, expected {expected} after {saves} saves")
                    page.click("#doneBtn")
                    wait_state(page, "ATTRACT", timeout=10)
                elif mode == 2:
                    page.click("#skipBtn")
                    wait_state(page, "ATTRACT", timeout=10)
                else:
                    page.fill("#initials", "SOA")
                    page.click("#saveBtn")
                    page.wait_for_function("() => document.getElementById('saveBtn').disabled")
                    saves += 1
                    entries = board_entries(page)
                    ids = [e["sessionId"] for e in entries]
                    if len(ids) != len(set(ids)):
                        failures.append(f"session {i}: duplicate sessionId on board: {ids}")
                    seen_ids |= set(ids)
                    expected = min(saves, 10)
                    if len(entries) != expected:
                        failures.append(f"session {i}: board holds {len(entries)} entries, expected {expected} after {saves} saves")
                    page.click("#runBackBtn")
                    started_via_runback = True
                if errors:
                    failures.append(f"session {i}: page errors: {errors[:3]}")
                    break
                if i % 10 == 0:
                    p1 = perf(page)
                    dt = time.time() - block_t0
                    fps = (p1["frames"] - block_p0["frames"]) / dt if dt > 0 and p1["frames"] >= 0 else -1
                    fps_blocks.append(round(fps, 1))
                    heap_blocks.append(p1["heap"])
                    print(f"[soak] {i}/{total_sessions} sessions ok · saves={saves} · "
                          f"board={len(board_entries(page))} · fps(block)={fps:.1f} · "
                          f"longtasks total={p1['longtasks']} · heap={p1['heap']}", flush=True)
                    block_t0 = time.time()
                    block_p0 = p1
                if failures:
                    break
            ctx.close()
            browser.close()
    finally:
        server.terminate()
    summary = dict(
        sessions_attempted=i if 'i' in dir() else 0,
        saves=saves,
        failures=failures,
        page_errors=errors if 'errors' in dir() else [],
        fps_blocks=fps_blocks,
        heap_blocks_bytes=heap_blocks,
        wall_seconds=round(time.time() - t_start, 1),
    )
    print(json.dumps(summary, indent=2))
    if out_path:
        Path(out_path).write_text(json.dumps(summary, indent=2))
        print("wrote", out_path)
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
