"""Difficulty tuning check for Pulse Triad.

Plays FULL-LENGTH (non-debug) sessions with two programmatic player profiles
from scripts/_driver.py and reports the scores/grades each profile lands:

  average — a plausible booth visitor. Should land mid-grades (B/C composite).
  strong  — a strong FPS player. Should be able to reach A/S composite.

Usage:
  ~/workspace/tools/pw-venv/bin/python scripts/tuning.py [sessions_per_profile] [out.json]
Serves dist/ itself on :4179. Requires `npm run build` first.
"""
import json
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from _driver import play_session  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PORT = 4179
BASE = f"http://127.0.0.1:{PORT}"


def main():
    per_profile = int(sys.argv[1]) if len(sys.argv) > 1 else 2
    out_path = sys.argv[2] if len(sys.argv) > 2 else None
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(PORT), "--directory", str(ROOT / "dist")],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.0)
    results = {}
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for profile in ("average", "strong"):
                runs = []
                for i in range(per_profile):
                    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
                    page = ctx.new_page()
                    errors = []
                    page.on("pageerror", lambda e, errs=errors: errs.append(str(e)))
                    page.goto(BASE + "/")
                    r = play_session(page, profile, seed=1000 + i)
                    r["pageerrors"] = errors
                    runs.append(r)
                    print(f"[{profile} #{i + 1}] total={r['total']} grade={r['grade']} "
                          f"scores={r['scores']}", flush=True)
                    print("   breakdown:", " | ".join(r["breakdown"].splitlines()), flush=True)
                    ctx.close()
                results[profile] = runs
            browser.close()
    finally:
        server.terminate()
    if out_path:
        Path(out_path).write_text(json.dumps(results, indent=2))
        print("wrote", out_path)


if __name__ == "__main__":
    main()
