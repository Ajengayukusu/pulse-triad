import { describe, it, expect } from "vitest";
import {
  mulberry32, seedFromDateString, paceAt, paceDelta, formatPaceDelta,
  type PaceSample,
} from "../src/pace";

describe("seeded daily course RNG", () => {
  it("mulberry32 is deterministic for the same seed", () => {
    const a = mulberry32(123456789);
    const b = mulberry32(123456789);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    expect(seqA).toEqual(seqB);
  });
  it("different seeds produce different sequences", () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    expect(seqA).not.toEqual(seqB);
  });
  it("values stay in [0, 1)", () => {
    const rng = mulberry32(seedFromDateString("2026-12-19:FLICK"));
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it("seedFromDateString is deterministic and returns a uint32", () => {
    const seed = seedFromDateString("2026-12-19");
    expect(seed).toBe(seedFromDateString("2026-12-19"));
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThanOrEqual(0xffffffff);
  });
  it("different dates and trial suffixes seed different courses", () => {
    expect(seedFromDateString("2026-12-19")).not.toBe(seedFromDateString("2026-12-20"));
    expect(seedFromDateString("2026-12-19:FLICK")).not.toBe(seedFromDateString("2026-12-19:REACT"));
  });
  it("two players on the same day get the same spawn sequence", () => {
    const day = "2026-12-19";
    const playerA = mulberry32(seedFromDateString(`${day}:FLICK`));
    const playerB = mulberry32(seedFromDateString(`${day}:FLICK`));
    const spawns = (rng: () => number) =>
      Array.from({ length: 25 }, () => ({ x: rng(), y: rng() }));
    expect(spawns(playerA)).toEqual(spawns(playerB));
  });
  it("FLICK draws never shift the REACT stream", () => {
    const day = "2026-12-19";
    // Player A hits many FLICK targets; player B hits few. Their REACT
    // hold/position/decoy sequences must still be identical.
    const flickA = mulberry32(seedFromDateString(`${day}:FLICK`));
    for (let i = 0; i < 60; i++) flickA();
    const reactA = mulberry32(seedFromDateString(`${day}:REACT`));
    const reactB = mulberry32(seedFromDateString(`${day}:REACT`));
    const rounds = (rng: () => number) =>
      Array.from({ length: 15 }, () => ({ hold: rng(), x: rng(), y: rng(), decoy: rng() }));
    expect(rounds(reactA)).toEqual(rounds(reactB));
  });
});

describe("champion pace interpolation and delta", () => {
  const samples: PaceSample[] = [
    { t: 0, score: 0 },
    { t: 30, score: 300 },
    { t: 60, score: 550 },
    { t: 90, score: 812 },
  ];
  it("paceAt returns null with no samples", () => {
    expect(paceAt([], 10)).toBeNull();
  });
  it("paceAt hits exact sample points", () => {
    expect(paceAt(samples, 0)).toBe(0);
    expect(paceAt(samples, 30)).toBe(300);
    expect(paceAt(samples, 90)).toBe(812);
  });
  it("paceAt interpolates linearly between samples", () => {
    expect(paceAt(samples, 15)).toBe(150);
    expect(paceAt(samples, 45)).toBe(425);
    expect(paceAt(samples, 75)).toBe(681);
  });
  it("paceAt clamps before the first and after the last sample", () => {
    expect(paceAt(samples, -5)).toBe(0);
    expect(paceAt(samples, 120)).toBe(812);
    expect(paceAt([{ t: 10, score: 100 }], 0)).toBe(100);
  });
  it("paceAt tolerates unsorted samples", () => {
    const shuffled = [samples[2], samples[0], samples[3], samples[1]];
    expect(paceAt(shuffled, 45)).toBe(425);
  });
  it("paceDelta is positive ahead, negative behind, rounded", () => {
    expect(paceDelta(samples, 30, 324)).toBe(24);
    expect(paceDelta(samples, 30, 289)).toBe(-11);
    expect(paceDelta(samples, 45, 425.4)).toBe(0);
  });
  it("paceDelta is null with no champion pace", () => {
    expect(paceDelta([], 30, 300)).toBeNull();
  });
  it("formatPaceDelta renders the chip label", () => {
    expect(formatPaceDelta(24, "AAA")).toBe("+24 vs AAA");
    expect(formatPaceDelta(-11, "AAA")).toBe("-11 vs AAA");
    expect(formatPaceDelta(0, "AAA")).toBe("EVEN vs AAA");
  });
});
