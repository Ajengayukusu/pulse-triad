import { describe, it, expect } from "vitest";
import { simulateProfiles, SIMULATION_SEED, SIMULATION_RUNS } from "../src/simulation";

// Calibration contract: mashing and random clicking must score near zero,
// casual play lands mid-scale, pro play near the top, and the ordering is
// strict. The printed table is the source of the README methodology
// numbers; the seed makes it reproduce exactly.
describe("scoring calibration simulation", () => {
  const summaries = simulateProfiles(SIMULATION_SEED, SIMULATION_RUNS);
  const byName = Object.fromEntries(summaries.map((s) => [s.profile, s]));

  it("prints the calibration table published in the README", () => {
    const lines = summaries.map((s) =>
      `${s.profile.padEnd(7)} flick ${s.flickMean.toFixed(1).padStart(6)}  react ${s.reactMean.toFixed(1).padStart(6)}  ` +
      `track ${s.trackMean.toFixed(1).padStart(6)}  composite mean ${s.compositeMean.toFixed(1).padStart(6)}  ` +
      `median ${s.compositeMedian}  p10 ${s.compositeP10}  p90 ${s.compositeP90}`);
    console.log(`\nSimulation: seed ${SIMULATION_SEED}, ${SIMULATION_RUNS} runs per profile\n${lines.join("\n")}`);
    expect(summaries).toHaveLength(4);
  });

  it("is deterministic for the published seed", () => {
    expect(simulateProfiles(SIMULATION_SEED, SIMULATION_RUNS)).toEqual(summaries);
  });

  it("masher scores near zero", () => {
    expect(byName.masher.compositeMean).toBeLessThan(80);
    expect(byName.masher.compositeP90).toBeLessThan(130);
    expect(byName.masher.reactMean).toBeLessThan(5);
  });

  it("random clicking scores near zero", () => {
    expect(byName.random.compositeMean).toBeLessThan(100);
    expect(byName.random.compositeP90).toBeLessThan(150);
  });

  it("ordering is strict: masher and random far below casual below pro", () => {
    expect(byName.masher.compositeMean).toBeLessThan(byName.casual.compositeMean - 250);
    expect(byName.random.compositeMean).toBeLessThan(byName.casual.compositeMean - 250);
    expect(byName.casual.compositeMean).toBeLessThan(byName.pro.compositeMean - 200);
  });

  it("casual lands mid-scale and pro near the top", () => {
    expect(byName.casual.compositeMean).toBeGreaterThan(350);
    expect(byName.casual.compositeMean).toBeLessThan(650);
    expect(byName.pro.compositeMean).toBeGreaterThan(750);
    expect(byName.pro.compositeMean).toBeLessThanOrEqual(999);
  });
});
