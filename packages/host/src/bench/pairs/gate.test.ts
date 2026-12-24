import { describe, expect, it } from "vitest";
import type { DuelResult } from "./duel.ts";
import { PAIR_GATE, type PairGate, gateProblem, meanPicks, pairReport, play } from "./gate.ts";

const result = (seed: number, picks: number | null, cap = 1000): DuelResult => ({ sites: 10, seed, rule: "app", picks, cap, target: 0.8, tau: 0.8, repeats: 0, chooseMs: 0, fitMs: 0, dense: [] });
const small: PairGate = { rule: "app", sites: 10, seeds: 2, basis: 100, limit: 110 };

/** The time limit of the 200 duels of one rule. They take some seconds. */
const DUELS_MS = 120_000;

describe("the gate of the pairs", () => {
  it("holds the rule of the app", { timeout: DUELS_MS }, () => {
    expect(gateProblem(PAIR_GATE, play(PAIR_GATE.rule, PAIR_GATE.sites, PAIR_GATE.seeds))).toBeUndefined();
  });

  it("fails for random pairs", { timeout: DUELS_MS }, () => {
    expect(gateProblem(PAIR_GATE, play("random", PAIR_GATE.sites, PAIR_GATE.seeds))).toMatch(/The limit is 242/);
  });

  it("has a limit of 2.5 standard errors of 0.05 above its basis", () => {
    expect(PAIR_GATE.limit).toBe(Math.round(PAIR_GATE.basis * Math.exp(2.5 * 0.05)));
  });
});

describe("gateProblem", () => {
  it("passes at the limit and fails above it", () => {
    expect(gateProblem(small, [result(1, 100), result(2, 120)])).toBeUndefined();
    expect(gateProblem(small, [result(1, 100), result(2, 122)])).toMatch(/110\.5 picks/);
  });

  it("counts a duel at its cap as the cap, and refuses a missing duel", () => {
    expect(meanPicks([result(1, null, 400), result(2, 100)])).toBeCloseTo(200, 8);
    expect(gateProblem(small, [result(1, null), result(2, 100)])).toMatch(/limit/);
    expect(gateProblem(small, [result(1, 100)])).toBe("The gate needs 2 duels, not 1.");
    expect(() => meanPicks([])).toThrow(RangeError);
  });
});

describe("pairReport", () => {
  it("compares each rule with the first rule for the same seeds", () => {
    const report = pairReport(10, new Map([["app", [result(1, 100), result(2, 200)]], ["random", [result(1, 200), result(2, null, 400)]]]));
    expect(report).toContain("| app | 2 | 141.4 | 1 | 0 |");
    expect(report).toContain("| random | 2 | 282.8 | 2.00 [2.00, 2.00] | 1 |");
    expect(() => pairReport(10, new Map())).toThrow(RangeError);
  });
});
