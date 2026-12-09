"""Shared Playwright driver for Pulse Triad QA scripts (tuning + soak).

Plays real sessions through the real UI (start button, canvas clicks, results
buttons) and reads everything back from window.__PULSE__, the DOM, or
localStorage. Player profiles are parameterised so the same driver can act
as an average player, a strong player, or a fast soak bot.

Run with the workspace Playwright venv:
  ~/workspace/tools/pw-venv/bin/python scripts/_driver.py  (imported, not run)
"""
import random
import time
from collections import deque

PROFILES = {
    # A plausible booth visitor: decent aim, ~340 ms reactions, loose tracking.
    "average": dict(flick_delay=0.46, flick_miss_every=4, react_ms=340,
                    react_fault=True, track_lag=0.16, track_noise=26.0, poll=0.03),
    # A strong FPS player: fast flicks, ~205 ms reactions, tight tracking.
    "strong": dict(flick_delay=0.15, flick_miss_every=0, react_ms=205,
                   react_fault=False, track_lag=0.02, track_noise=4.0, poll=0.02),
    # Soak bot: fast and consistent; score value does not matter, stability does.
    "soak": dict(flick_delay=0.05, flick_miss_every=0, react_ms=185,
                 react_fault=False, track_lag=0.03, track_noise=6.0, poll=0.02),
}


def ev(page, expr):
    return page.evaluate(expr)


def state(page):
    return ev(page, "() => window.__PULSE__.getState()")


def wait_state(page, want, timeout=30.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = state(page)
        if s == want:
            return s
        time.sleep(0.05)
    raise TimeoutError(f"wanted state {want}, stuck at {state(page)}")


def wait_any_state(page, wants, timeout=30.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        s = state(page)
        if s in wants:
            return s
        time.sleep(0.05)
    raise TimeoutError(f"wanted one of {wants}, stuck at {state(page)}")


def play_flick(page, prof, rng):
    clicks = 0
    while state(page) == "FLICK":
        targets = ev(page, "() => window.__PULSE__.getFlickTargets()")
        if targets:
            t = targets[0]
            clicks += 1
            if prof["flick_miss_every"] and clicks % prof["flick_miss_every"] == 0:
                x = min(t["x"] + t["r"] + 46, 1430)
                page.mouse.click(x, t["y"])
            else:
                page.mouse.click(t["x"], t["y"])
            time.sleep(prof["flick_delay"])
        else:
            time.sleep(0.02)


def play_react(page, prof, rng):
    fault_done = False
    while state(page) == "REACT":
        rs = ev(page, "() => window.__PULSE__.getReactState()")
        if rs["phase"] == "signal":
            # Aim for the profile's reaction time from first sight of the signal.
            time.sleep(max(0.0, prof["react_ms"] / 1000.0 - 0.03))
            page.mouse.click(rs["x"], rs["y"])
            time.sleep(0.05)
        elif rs["phase"] == "hold" and prof["react_fault"] and not fault_done:
            # Average players jump the gun once in a while.
            if rng.random() < 0.25:
                page.mouse.click(rs["x"], rs["y"])
                fault_done = True
                time.sleep(0.05)
            else:
                time.sleep(prof["poll"])
        else:
            time.sleep(prof["poll"])


def play_track(page, prof, rng):
    history = deque()  # (monotonic time, x, y) of the orb
    while state(page) == "TRACK":
        orb = ev(page, "() => window.__PULSE__.getTrackOrb()")
        now = time.monotonic()
        history.append((now, orb["x"], orb["y"]))
        target = history[0]
        while len(history) > 1 and now - history[0][0] >= prof["track_lag"]:
            target = history.popleft()
        x = target[1] + rng.gauss(0, prof["track_noise"])
        y = target[2] + rng.gauss(0, prof["track_noise"])
        page.mouse.move(x, y, steps=2)
        time.sleep(prof["poll"])


def read_results(page):
    scores = ev(page, "() => window.__PULSE__.getScores()")
    breakdown = page.inner_text("#breakdown")
    grade = page.inner_text("#finalGrade")
    total = page.inner_text("#finalScore")
    return dict(scores=scores, breakdown=breakdown, grade=grade, total=int(total))


def play_session(page, profile_name, seed=0):
    """Play one full booth session from ATTRACT to RESULTS. Returns results."""
    prof = PROFILES[profile_name]
    rng = random.Random(seed)
    page.click("#startBtn")
    wait_any_state(page, ["FLICK", "COUNTDOWN"], timeout=10)
    wait_state(page, "FLICK", timeout=15)
    play_flick(page, prof, rng)
    wait_state(page, "REACT", timeout=15)
    play_react(page, prof, rng)
    wait_state(page, "TRACK", timeout=15)
    play_track(page, prof, rng)
    wait_state(page, "RESULTS", timeout=20)
    return read_results(page)


def board_entries(page):
    return ev(page, """() => {
      try {
        const raw = localStorage.getItem('pulsetriad.v1.board.today');
        return raw ? JSON.parse(raw).entries : [];
      } catch { return []; }
    }""")
