import { ladderOf } from "@pairrank/ratings";
import { describe, expect, it } from "vitest";
import { APP_RECENT, OVERALL, RULES, type ShownPair, chooseRandom, chooseWithoutFullSearch, duel, siteOf, sitesState, tasteOf } from "./duel.ts";

const SMALL = 12;

describe("the duel", () => {
  it("gives the same taste and the same count again for a seed, and another taste for another seed", () => {
    expect(tasteOf(SMALL, 1)).toEqual(tasteOf(SMALL, 1));
    expect(tasteOf(SMALL, 2)).not.toEqual(tasteOf(SMALL, 1));
    const first = duel({ sites: SMALL, seed: 1, rule: "app" });
    const second = duel({ sites: SMALL, seed: 1, rule: "app" });
    expect({ ...second, chooseMs: 0, fitMs: 0 }).toEqual({ ...first, chooseMs: 0, fitMs: 0 });
    expect(first.picks).not.toBeNull();
    expect(first.tau).toBeGreaterThanOrEqual(first.target);
  });

  it("starts with sites of the domain example and no picks", () => {
    const state = sitesState(3);
    expect([...state.sites.values()].map((site) => site.url)).toEqual(["https://s0.example/", "https://s1.example/", "https://s2.example/"]);
    expect(state.picks.size).toBe(0);
  });

  it("stops at the cap with no count when the target is out of reach", () => {
    const result = duel({ sites: SMALL, seed: 1, rule: "random" }, { target: 1.1, cap: 30 });
    expect(result.picks).toBeNull();
    expect(result.cap).toBe(30);
  });

  it("probes the dense fit, which is the fit of the ladder under 200 sites, so the pairs agree", () => {
    const result = duel({ sites: SMALL, seed: 3, rule: "app" }, { probeEvery: 10 });
    expect(result.dense.length).toBeGreaterThan(0);
    for (const probe of result.dense) {
      expect(probe.same).toBe(true);
      expect(probe.information).toBeCloseTo(1, 10);
      expect(probe.se).toBeCloseTo(1, 10);
    }
  });

  it("plays each rule to the target on a small list", () => {
    for (const rule of Object.keys(RULES) as (keyof typeof RULES)[]) {
      const result = duel({ sites: SMALL, seed: 2, rule });
      expect(result.picks, rule).not.toBeNull();
    }
  });
});

describe("the rules", () => {
  const state = sitesState(4);
  const ladder = ladderOf(state, OVERALL);
  const sites = [0, 1, 2, 3].map(siteOf);
  // Each pair is recent, but the pair of s2 and s3.
  const recent: ShownPair[] = [
    ["s0", "s1"],
    ["s0", "s2"],
    ["s0", "s3"],
    ["s1", "s2"],
    ["s1", "s3"],
  ];
  const key = (pair: { a: string; b: string }): string => [pair.a, pair.b].sort().join(" ");
  const seeds = Array.from({ length: 40 }, (_, i) => `seed-${String(i)}`);

  it("gives the one fresh pair with the full search of the app", () => {
    for (const seed of seeds) expect(key(RULES.app.choose({ ladder, sites, seed, recent })!)).toBe("s2 s3");
  });

  it("gives a recent pair at times with no full search, and never a filler", () => {
    const pairs = seeds.map((seed) => chooseWithoutFullSearch({ ladder, sites, seed, recent })!);
    for (const pair of pairs) expect(sites).toEqual(expect.arrayContaining([pair.a, pair.b]));
    expect(pairs.some((pair) => key(pair) !== "s2 s3")).toBe(true);
  });

  it("gives a random pair of two different sites, and no pair for one site", () => {
    for (const seed of seeds) {
      const pair = chooseRandom({ ladder, sites, seed, recent: [] })!;
      expect(pair.a).not.toBe(pair.b);
    }
    expect(chooseRandom({ ladder, sites: ["s0"], seed: "one", recent: [] })).toBeUndefined();
  });

  it("avoids the last pairs of the app window", () => {
    expect(RULES.app.recent).toBe(APP_RECENT);
    expect(RULES["no recent"].recent).toBe(0);
    expect(RULES["dense fit"].ladder.denseLimit).toBe(Number.POSITIVE_INFINITY);
  });
});
