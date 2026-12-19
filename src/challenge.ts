// Shareable challenge links: pure functions, no DOM.
//
// A challenge is carried in the URL hash, for example
//   #/challenge/AAA-812-2026-12-19-k7
// (initials, composite, local date, short checksum). Opening the link shows
// a "BEAT AAA 812" banner on the attract screen and the results screen
// calls the finish against that score. The checksum means editing the
// initials, score or date in a copied link is rejected instead of silently
// becoming a different challenge. A hand typed link without the checksum
// segment is still accepted as a plain target, since a challenge carries
// no authority beyond the number to beat.
//
// The #/display route is untouched: it is matched before this parser runs,
// and this parser returns null for any hash that is not a challenge.

export interface Challenge {
  initials: string; // 1-3 uppercase letters
  composite: number; // 0-999
  date: string; // YYYY-MM-DD, a real calendar day
}

// Keep only A-Z, uppercase, cap at 3. Falls back to "ACE", the same default
// the results screen uses when no initials are entered.
export function sanitizeInitials(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
  return clean || "ACE";
}

function clampComposite(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(999, Math.round(n)));
}

// Real calendar day check: shape plus a UTC round trip, so 2026-02-30 and
// 2026-13-01 are rejected while 2028-02-29 is accepted.
export function isValidChallengeDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

// Two base36 characters from an FNV-1a hash of the payload. Not security,
// just tamper evidence for a copied link.
function checksum(payload: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  return (h >>> 0).toString(36).padStart(2, "0").slice(-2);
}

// Encode a challenge as a URL hash. Inputs are sanitized and clamped, so
// anything the game itself produces always decodes cleanly. An invalid
// date is replaced by the epoch day rather than producing a dead link;
// callers pass todayString(), which is always valid.
export function encodeChallenge(challenge: Challenge): string {
  const initials = sanitizeInitials(challenge.initials);
  const composite = clampComposite(challenge.composite);
  const date = isValidChallengeDate(challenge.date) ? challenge.date : "1970-01-01";
  const payload = `${initials}-${composite}-${date}`;
  return `#/challenge/${payload}-${checksum(payload)}`;
}

// Decode a URL hash into a challenge, or null when it is not a valid
// challenge link: wrong route, malformed fields, score out of range,
// impossible date, or a checksum that does not match the payload
// (a tampered copied link).
export function parseChallengeHash(hash: string): Challenge | null {
  const m = /^#\/challenge\/([A-Za-z]{1,3})-(\d{1,3})-(\d{4}-\d{2}-\d{2})(?:-([0-9a-z]{2}))?\/?$/.exec(hash.trim());
  if (!m) return null;
  const initials = m[1].toUpperCase();
  const composite = Number(m[2]);
  const date = m[3];
  if (!Number.isInteger(composite) || composite < 0 || composite > 999) return null;
  if (!isValidChallengeDate(date)) return null;
  if (m[4] !== undefined && m[4] !== checksum(`${initials}-${composite}-${date}`)) return null;
  return { initials, composite, date };
}

// Full shareable URL for a challenge, based on the page the player is on:
// same origin and path, query and old hash dropped.
export function challengeUrl(currentUrl: string, challenge: Challenge): string {
  const base = currentUrl.split("#")[0].split("?")[0];
  return `${base}${encodeChallenge(challenge)}`;
}

export type ChallengeVerdict = "beat" | "missed" | "even";

// Finish-line verdict: strictly above the challenge score beats it.
export function challengeVerdict(total: number, challenge: Challenge): ChallengeVerdict {
  if (total > challenge.composite) return "beat";
  if (total < challenge.composite) return "missed";
  return "even";
}
