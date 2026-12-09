"""Render the Pulse Triad cover image from scripts/cover.html.

The cover is drawn from the game's own identity (daylight sky ground, ink
outlines, the three signal colours, the Triad Ring closing around the three
trial glyphs). No third-party logos or artwork.

Usage:
  ~/workspace/tools/pw-venv/bin/python scripts/make_cover.py [out.png]
Default output: ../../files/cover-pulse-triad.png (1920x1080).
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = HERE.parent.parent / "files" / "cover-pulse-triad.png"


def main():
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    out.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1920, "height": 1080})
        page.goto((HERE / "cover.html").as_uri())
        page.wait_for_timeout(400)
        page.screenshot(path=str(out))
        browser.close()
    print("wrote", out)


if __name__ == "__main__":
    main()
