/**
 * The runner of the pair bench. It compares the rules of the pairs at one count of sites:
 *
 *     node packages/host/src/bench/pairs/run.ts --sites 20 --seeds 50 [--rule app --rule random]
 *
 * The first rule is the one that the report compares with. With no `--rule`, the runner plays each rule.
 */
import { parseArgs } from "node:util";
import { RULE_NAMES, type RuleName } from "./duel.ts";
import { pairReport, play } from "./gate.ts";

const { values } = parseArgs({ options: { sites: { type: "string" }, seeds: { type: "string" }, rule: { type: "string", multiple: true } }, strict: true });
const sites = Number(values.sites ?? "20");
const seeds = Number(values.seeds ?? "50");
const isRule = (name: string): name is RuleName => (RULE_NAMES as readonly string[]).includes(name);
const rules = (values.rule ?? [...RULE_NAMES]).filter(isRule);
if (!Number.isInteger(sites) || sites < 3 || !Number.isInteger(seeds) || seeds < 2 || rules.length !== (values.rule ?? RULE_NAMES).length) {
  process.stderr.write(`The runner needs --sites <3 or more>, --seeds <2 or more> and an optional --rule <${RULE_NAMES.join(" | ")}>.\n`);
  process.exit(2);
}
process.stdout.write(pairReport(sites, new Map(rules.map((rule) => [rule, play(rule, sites, seeds)]))));
