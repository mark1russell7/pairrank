/**
 * The gate and the report of the pair bench. The gate holds the rule of the app, so a change cannot make the duel
 * slower to learn. The test `gate.test.ts` plays its duels, so the test job of CI holds the gate.
 *
 * A count of picks has no noise of time: the same code gives the same counts again. But a change of one draw changes
 * all later pairs of a duel. Thus one seed tells little, and the gate reads the mean of many seeds.
 *
 * @packageDocumentation
 */
import { type DuelResult, RULES, type RuleName, TARGET_TAU, duel } from "./duel.ts";

/** One gated case: a rule at a count of sites, and the largest mean count of picks. */
export interface PairGate {
  readonly rule: RuleName;
  readonly sites: number;
  /** The count of the seeds. The duels use the seeds 1 to `seeds`. */
  readonly seeds: number;
  /** The geometric mean of the picks of the duels that set the limit. */
  readonly basis: number;
  /** The largest geometric mean of the picks that passes. */
  readonly limit: number;
}

/**
 * The gate of the rule of the app at 20 sites, from 200 duels of 2026-12-24.
 *
 * - The rule `app` has the mean 213.6, and the rule `random` has the mean 271.9.
 * - The logarithm of the ratio of two equal rules has a standard error of 0.05.
 * - The limit is 2.5 standard errors above the basis: `213.6 * exp(0.125)`. An equal rule passes, and `random` fails.
 */
export const PAIR_GATE: PairGate = { rule: "app", sites: 20, seeds: 200, basis: 213.6, limit: 242 };

/** This function plays one duel for each seed from 1 to `seeds`. */
export function play(rule: RuleName, sites: number, seeds: number): DuelResult[] {
  return Array.from({ length: seeds }, (_, i) => duel({ sites, seed: i + 1, rule }));
}

/**
 * This function gives the geometric mean of the picks of the duels. A duel that stopped at its cap counts as the cap.
 * One slow seed has less weight in this mean than in the arithmetic mean.
 */
export function meanPicks(results: readonly DuelResult[]): number {
  if (results.length === 0) throw new RangeError("meanPicks: the mean needs one duel or more.");
  return Math.exp(results.reduce((sum, result) => sum + Math.log(result.picks ?? result.cap), 0) / results.length);
}

/** This function gives the reason that the duels fail the gate, or `undefined` when they pass. */
export function gateProblem(gate: PairGate, results: readonly DuelResult[]): string | undefined {
  if (results.length !== gate.seeds) return `The gate needs ${String(gate.seeds)} duels, not ${String(results.length)}.`;
  const mean = meanPicks(results);
  if (mean <= gate.limit) return undefined;
  return `At ${String(gate.sites)} sites, the duel needs ${mean.toFixed(1)} picks to find the order. The limit is ${String(gate.limit)}.`;
}

/** This function gives the mean and the standard error of a list of numbers. */
function meanAndError(values: readonly number[]): { readonly mean: number; readonly error: number } {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return { mean, error: Math.sqrt(variance / values.length) };
}

/**
 * This function gives the report of the duels of one count of sites, in Markdown. The column of the ratio compares each
 * rule with the first rule, for the same seeds. Its interval is 2 standard errors on each side.
 */
export function pairReport(sites: number, played: ReadonlyMap<RuleName, readonly DuelResult[]>): string {
  const [first] = played.values();
  if (first === undefined || first.length < 2) throw new RangeError("pairReport: the report needs a rule with two duels or more.");
  const logs = (results: readonly DuelResult[]): number[] => results.map((result) => Math.log(result.picks ?? result.cap));
  const base = logs(first);
  const lines = [
    `Each duel has ${String(sites)} sites. It ends when the Kendall tau of the ladder and the taste is ${String(TARGET_TAU)}.`,
    "",
    "| Rule | Duels | Mean picks | Ratio to the first rule | At the cap | What it does |",
    "| --- | ---: | ---: | --- | ---: | --- |",
  ];
  for (const [rule, results] of played) {
    const { mean, error } = meanAndError(logs(results).map((value, i) => value - base[i]!));
    const ratio = results === first ? "1" : `${Math.exp(mean).toFixed(2)} [${Math.exp(mean - 2 * error).toFixed(2)}, ${Math.exp(mean + 2 * error).toFixed(2)}]`;
    const capped = results.filter((result) => result.picks === null).length;
    lines.push(`| ${rule} | ${String(results.length)} | ${meanPicks(results).toFixed(1)} | ${ratio} | ${String(capped)} | ${RULES[rule].describe} |`);
  }
  return `${lines.join("\n")}\n`;
}
