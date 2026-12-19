import { describe, it, expect } from "vitest";
import {
  encodeChallenge, parseChallengeHash, challengeUrl, challengeVerdict,
  sanitizeInitials, isValidChallengeDate, type Challenge,
} from "../src/challenge";

describe("challenge link encode/decode", () => {
  const challenge: Challenge = { initials: "AAA", composite: 812, date: "2026-12-19" };

  it("round-trips through the URL hash", () => {
    const hash = encodeChallenge(challenge);
    expect(hash).toMatch(/^#\/challenge\/AAA-812-2026-12-19-[0-9a-z]{2}$/);
    expect(parseChallengeHash(hash)).toEqual(challenge);
  });

  it("round-trips edge scores and short initials", () => {
    for (const c of [
      { initials: "A", composite: 0, date: "2027-01-13" },
      { initials: "ZZ", composite: 999, date: "2028-02-29" },
      { initials: "ACE", composite: 450, date: "2026-01-01" },
    ] as Challenge[]) {
      expect(parseChallengeHash(encodeChallenge(c))).toEqual(c);
    }
  });

  it("encode sanitizes initials and clamps the composite", () => {
    expect(parseChallengeHash(encodeChallenge({ initials: "a1b2c3d", composite: 1400, date: "2026-12-19" })))
      .toEqual({ initials: "ABC", composite: 999, date: "2026-12-19" });
    expect(parseChallengeHash(encodeChallenge({ initials: "", composite: -5, date: "2026-12-19" })))
      .toEqual({ initials: "ACE", composite: 0, date: "2026-12-19" });
    expect(sanitizeInitials(" x-y ")).toBe("XY");
  });

  it("accepts a hand typed link without the checksum segment", () => {
    expect(parseChallengeHash("#/challenge/AAA-812-2026-12-19")).toEqual(challenge);
    expect(parseChallengeHash("#/challenge/aaa-812-2026-12-19")).toEqual(challenge);
  });

  it("rejects a tampered copied link (score, initials or date edited)", () => {
    const hash = encodeChallenge(challenge);
    expect(parseChallengeHash(hash.replace("812", "999"))).toBeNull();
    expect(parseChallengeHash(hash.replace("AAA", "BBB"))).toBeNull();
    expect(parseChallengeHash(hash.replace("2026-12-19", "2026-12-20"))).toBeNull();
    expect(parseChallengeHash(hash.slice(0, -1) + "0")).toBeNull();
  });

  it("rejects malformed and out-of-range links", () => {
    for (const bad of [
      "",
      "#/display",
      "#/challenge/",
      "#/challenge/AAA",
      "#/challenge/AAAA-812-2026-12-19",
      "#/challenge/AAA-1000-2026-12-19",
      "#/challenge/AAA--1-2026-12-19",
      "#/challenge/AAA-81.5-2026-12-19",
      "#/challenge/AAA-812-19-12-2026",
      "#/challenge/AAA-812-2026-02-30",
      "#/challenge/AAA-812-2026-13-01",
      "#/challenge/AAA-812-2026-12-19-extra",
      "challenge/AAA-812-2026-12-19",
      "#/challenge/AAA-812-2026-12-19?x=1",
    ]) {
      expect(parseChallengeHash(bad), bad).toBeNull();
    }
  });

  it("validates real calendar dates, including leap years", () => {
    expect(isValidChallengeDate("2028-02-29")).toBe(true);
    expect(isValidChallengeDate("2026-02-29")).toBe(false);
    expect(isValidChallengeDate("2026-04-31")).toBe(false);
    expect(isValidChallengeDate("2026-12-31")).toBe(true);
    expect(isValidChallengeDate("19-12-2026")).toBe(false);
  });

  it("challengeUrl replaces query and old hash, keeps origin and path", () => {
    const url = challengeUrl("https://ajengayukusu.github.io/pulse-triad/?debug=1#/display", challenge);
    expect(url.startsWith("https://ajengayukusu.github.io/pulse-triad/#/challenge/AAA-812-2026-12-19-")).toBe(true);
    expect(parseChallengeHash(new URL(url).hash)).toEqual(challenge);
  });

  it("verdict is beat only strictly above the challenge score", () => {
    expect(challengeVerdict(813, challenge)).toBe("beat");
    expect(challengeVerdict(812, challenge)).toBe("even");
    expect(challengeVerdict(811, challenge)).toBe("missed");
  });
});
