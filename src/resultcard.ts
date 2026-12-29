// Take-home result card: a PNG rendered entirely on-device (Canvas 2D) with
// a QR code back to the game. The QR carries the player's shareable
// challenge link, so scanning it opens the game with a "BEAT <initials>
// <score>" target. QR generation is bundled (qrcode package), no network,
// no external API, works at an offline booth.
import QRCode from "qrcode";
import { gradeForScore, type Grade } from "./scoring";

export const DEMO_URL = "https://ajengayukusu.github.io/pulse-triad/";

export interface ResultCardData {
  composite: number;
  grade: Grade;
  title: string;
  flick: number;
  react: number;
  track: number;
  date: Date;
  // Challenge link the QR points to. Defaults to the plain demo URL.
  url?: string;
  // Line printed beside the QR, e.g. "Scan to beat AAA 812".
  urlLabel?: string;
}

const INK = "#1D0B33";
const PAPER = "#FFF6E9";
const BLUE = "#00A8E0";
const ORANGE = "#FF4D6D";
const TEAL = "#12B981";
const GOLD = "#F5A623";

function pad3(n: number): string {
  return String(Math.max(0, Math.min(999, Math.round(n)))).padStart(3, "0");
}

export async function renderResultCard(data: ResultCardData): Promise<HTMLCanvasElement> {
  const W = 1080, H = 1540;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;

  // Daylight arena paper + ink frame.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 10;
  ctx.strokeRect(28, 28, W - 56, H - 56);

  ctx.textAlign = "center";
  ctx.fillStyle = INK;
  ctx.font = "900 92px Russo One, Chakra Petch, system-ui, sans-serif";
  ctx.fillText("PULSE TRIAD", W / 2, 168);
  ctx.font = "700 34px Chakra Petch, system-ui, sans-serif";
  ctx.fillText("90 SECONDS · THREE SKILLS · ONE GRADE", W / 2, 226);

  // Triad Ring: three arcs in the trial colors, grade in the middle.
  const cx = W / 2, cy = 520, r = 205;
  const arcs: Array<[string, number]> = [
    [BLUE, data.flick / 333],
    [ORANGE, data.react / 333],
    [TEAL, data.track / 333],
  ];
  ctx.lineCap = "round";
  arcs.forEach(([color, frac], i) => {
    const start = -Math.PI / 2 + (i * 2 * Math.PI) / 3 + 0.06;
    const span = (2 * Math.PI) / 3 - 0.12;
    ctx.strokeStyle = "rgba(18,33,46,0.12)";
    ctx.lineWidth = 34;
    ctx.beginPath(); ctx.arc(cx, cy, r, start, start + span); ctx.stroke();
    ctx.strokeStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, r, start, start + span * Math.max(0.02, Math.min(1, frac))); ctx.stroke();
  });
  ctx.fillStyle = GOLD;
  ctx.font = "900 190px Russo One, Chakra Petch, system-ui, sans-serif";
  ctx.fillText(data.grade, cx, cy + 68);

  ctx.fillStyle = INK;
  ctx.font = "900 150px Russo One, Chakra Petch, system-ui, sans-serif";
  ctx.fillText(pad3(data.composite), W / 2, 905);
  ctx.font = "800 44px Chakra Petch, system-ui, sans-serif";
  ctx.fillText(data.title.toUpperCase(), W / 2, 968);

  // Per-trial breakdown.
  const rows: Array<[string, number, string]> = [
    ["FLICK", data.flick, BLUE],
    ["REACT", data.react, ORANGE],
    ["TRACK", data.track, TEAL],
  ];
  ctx.font = "800 40px Chakra Petch, system-ui, sans-serif";
  rows.forEach(([name, score, color], i) => {
    const x = W / 2 + (i - 1) * 300;
    ctx.fillStyle = color;
    ctx.fillText(name, x, 1058);
    ctx.fillStyle = INK;
    ctx.font = "900 64px Russo One, Chakra Petch, system-ui, sans-serif";
    ctx.fillText(pad3(score), x, 1130);
    ctx.font = "800 34px Chakra Petch, system-ui, sans-serif";
    ctx.fillText(`GRADE ${gradeForScore(score)}`, x, 1178);
    ctx.font = "800 40px Chakra Petch, system-ui, sans-serif";
  });

  // QR to the challenge link, bottom-left; date + URL bottom-right.
  const qrUrl = data.url ?? DEMO_URL;
  const qrCanvas = document.createElement("canvas");
  await QRCode.toCanvas(qrCanvas, qrUrl, {
    width: 168, margin: 1, errorCorrectionLevel: "M",
    color: { dark: INK, light: "#FFFFFF" },
  });
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(72, H - 236, 184, 184);
  ctx.drawImage(qrCanvas, 80, H - 228, 168, 168);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = "800 36px Chakra Petch, system-ui, sans-serif";
  ctx.fillText(data.urlLabel ?? "Scan to play", 292, H - 168);
  ctx.font = "600 30px Chakra Petch, system-ui, sans-serif";
  ctx.fillText("ajengayukusu.github.io/pulse-triad", 292, H - 118);
  ctx.fillText(
    data.date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
    292, H - 72,
  );
  return c;
}

export async function downloadResultCard(data: ResultCardData): Promise<void> {
  const canvas = await renderResultCard(data);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png"));
  if (!blob) return;
  const file = new File([blob], `pulse-triad-${pad3(data.composite)}-${data.grade}.png`, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.canShare && nav.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Pulse Triad result", text: `I scored ${pad3(data.composite)} (grade ${data.grade}) on Pulse Triad. Beat me: ${data.url ?? DEMO_URL}` });
      return;
    } catch { /* share dismissed: fall through to download */ }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
