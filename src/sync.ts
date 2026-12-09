// Offline tab-to-tab sync for the leaderboard display view.
// Primary: BroadcastChannel. Fallback: localStorage `storage` events on a ping
// key (and on the board key itself). No network is used at any point: both
// views must be open in tabs of the same browser on the same machine.
import { BOARD_KEY } from "./store";

export type SyncType = "session-start" | "live-score" | "session-end" | "board-updated" | "heartbeat";
export interface SyncMsg { type: SyncType; payload?: Record<string, unknown>; ts: number; nonce: string; }

const CHANNEL_NAME = "pulsetriad.v1.channel";
const PING_KEY = "pulsetriad.v1.ping";

let bc: BroadcastChannel | null = null;
try { bc = new BroadcastChannel(CHANNEL_NAME); } catch { bc = null; }

export function publish(type: SyncType, payload?: Record<string, unknown>): void {
  const msg: SyncMsg = { type, payload, ts: Date.now(), nonce: Math.random().toString(36).slice(2, 10) };
  try { bc?.postMessage(msg); } catch { /* channel closed: storage fallback below still fires */ }
  try { localStorage.setItem(PING_KEY, JSON.stringify(msg)); } catch { /* storage blocked */ }
}

export function subscribe(cb: (msg: SyncMsg) => void): void {
  if (bc) {
    bc.addEventListener("message", (e: MessageEvent) => {
      const m = e.data as SyncMsg;
      if (m && typeof m.type === "string") cb(m);
    });
  }
  window.addEventListener("storage", (e: StorageEvent) => {
    if (e.key === PING_KEY && e.newValue) {
      try { const m = JSON.parse(e.newValue) as SyncMsg; if (m && typeof m.type === "string") cb(m); } catch { /* malformed ping: ignore */ }
    } else if (e.key === BOARD_KEY) {
      // The board itself changed in another tab: wake the display up.
      cb({ type: "board-updated", ts: Date.now(), nonce: "storage" });
    }
  });
}
