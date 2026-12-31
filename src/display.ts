// Leaderboard Display view (#/display): a second-monitor, full-screen board.
// Reads the board from localStorage (single source of truth) and wakes up on
// sync messages from the game tab. Works fully offline; if opened alone it
// simply shows the current board.
import { loadBoard, loadArchive, ensureRollover, type BoardEntry } from "./store";
import { composite } from "./scoring";
import { subscribe } from "./sync";
import { loadSettings, effectiveReducedMotion } from "./settings";
import { formatPaceDelta } from "./pace";

// NOW PLAYING watchdog: live scores arrive about 4x/second during trials
// (gaps are the 3 s countdown and 2 s interstitials). If nothing has
// arrived for this long, the session is over or the game tab is gone, and
// the strip must not keep claiming someone is playing.
export const NOW_PLAYING_TIMEOUT_MS = 7000;
export function isNowPlayingStale(lastLiveAtMs: number, nowMs: number): boolean {
  return lastLiveAtMs > 0 && nowMs - lastLiveAtMs > NOW_PLAYING_TIMEOUT_MS;
}

// An entry is only shown if its composite recomputes exactly from its
// per-trial scores (cheap tamper evidence against casual localStorage edits).
function verified(e: BoardEntry): boolean {
  return e.composite === composite(e.flick, e.react, e.track);
}

export function initDisplay(): void {
  const root = document.getElementById("displayRoot")!;
  root.classList.remove("hidden");
  document.body.classList.toggle("reduced-motion", effectiveReducedMotion(loadSettings()));

  const boardEl = document.getElementById("displayBoard")!;
  const nowEl = document.getElementById("nowPlaying")!;
  const liveEl = document.getElementById("liveDot")!;
  const yestEl = document.getElementById("yesterdayLine")!;
  let highlightSession: string | null = null;
  let lastHeartbeat = 0;
  let lastLiveAt = 0;

  function renderYesterday(): void {
    const archive = loadArchive();
    if (!archive || !archive.entries.length) { yestEl.classList.add("hidden"); yestEl.textContent = ""; return; }
    const parts = archive.entries.map((e, i) => `${i + 1} · ${e.initials} ${String(e.composite).padStart(3, "0")}`).join("   ");
    yestEl.textContent = `YESTERDAY'S TOP 3 (${archive.date}) — ${parts}`;
    yestEl.classList.remove("hidden");
  }
  function renderBoard(): void {
    renderYesterday();
    const entries = loadBoard().filter(verified);
    if (!entries.length) {
      boardEl.innerHTML = `<div class="display-empty"><div class="empty-ring" aria-hidden="true"></div>No scores yet today.<br/>Be the first on the board.</div>`;
      return;
    }
    boardEl.innerHTML = entries.map((e, i) => `
      <div class="display-row${e.sessionId === highlightSession ? " highlight" : ""}" data-grade="${e.grade}">
        <span class="d-rank">${i + 1}</span>
        <span class="d-initials">${e.initials}</span>
        <span class="d-score">${String(e.composite).padStart(3, "0")}</span>
        <span class="d-grade">${e.grade}</span>
      </div>`).join("");
  }
  function setNowPlaying(text: string | null): void {
    if (text) { nowEl.textContent = text; nowEl.classList.remove("hidden"); }
    else nowEl.classList.add("hidden");
  }
  function checkLive(): void {
    if (isNowPlayingStale(lastLiveAt, Date.now())) {
      setNowPlaying(null);
      lastLiveAt = 0;
    }
    const fresh = Date.now() - lastHeartbeat < 12000;
    liveEl.textContent = fresh ? "● LIVE" : "● STANDBY";
    liveEl.classList.toggle("on", fresh);
    // The display can be the only tab open at midnight: roll the day over
    // itself (archive written once, guarded in the store).
    if (ensureRollover()) renderBoard();
  }

  // Fullscreen button for the second monitor. Feature-detected: hidden
  // where the Fullscreen API is unavailable.
  const fsBtn = document.getElementById("displayFsBtn") as HTMLButtonElement | null;
  if (fsBtn) {
    if (!document.documentElement.requestFullscreen) fsBtn.classList.add("hidden");
    else {
      const syncFsLabel = () => { fsBtn.textContent = document.fullscreenElement ? "EXIT FULLSCREEN" : "FULLSCREEN"; };
      fsBtn.addEventListener("click", () => {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* already exiting */ });
        else void document.documentElement.requestFullscreen().catch(() => { /* denied: stay windowed */ });
      });
      document.addEventListener("fullscreenchange", syncFsLabel);
      syncFsLabel();
    }
  }

  renderBoard();
  checkLive();
  window.setInterval(checkLive, 2000);

  subscribe((msg) => {
    if (msg.type === "heartbeat") { lastHeartbeat = msg.ts; checkLive(); }
    else if (msg.type === "session-start") {
      lastLiveAt = msg.ts;
      setNowPlaying("NOW PLAYING — NEW SESSION");
    } else if (msg.type === "live-score" && msg.payload) {
      lastLiveAt = msg.ts;
      const p = msg.payload as { trial?: string; composite?: number; paceDelta?: number | null; paceInitials?: string; paceIsYesterday?: boolean };
      const pace = typeof p.paceDelta === "number" && p.paceInitials
        ? ` · ${formatPaceDelta(p.paceDelta, p.paceInitials)}${p.paceIsYesterday ? " (yesterday)" : ""}`
        : "";
      setNowPlaying(`NOW PLAYING — ${p.trial ?? ""} · SCORE ${String(p.composite ?? 0).padStart(3, "0")}${pace}`);
    } else if (msg.type === "session-end") {
      // The session ended (results, practice results, or back to attract):
      // clear NOW PLAYING immediately, never leave a finished score up.
      lastLiveAt = 0;
      setNowPlaying(null);
    } else if (msg.type === "board-updated") {
      const sid = (msg.payload?.sessionId as string | undefined) ?? null;
      if (sid) highlightSession = sid;
      renderBoard();
    }
  });
  // Same-tab / focus safety net: re-read the board when the tab regains focus.
  window.addEventListener("focus", renderBoard);
}
