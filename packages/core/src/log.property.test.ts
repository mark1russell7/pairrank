import { type Random, random } from "@mark1russell7/rigor-generators";
import { describe, expect, it } from "vitest";
import { type Event, type Outcome, type Scope, parseEvent } from "./events.ts";
import { type State, apply, createState, picksIn, replay } from "./state.ts";

/** The count of the random logs of each property, and the count of the events of each log. */
const LOGS = 150;
const EVENTS = 80;

const SITES = ["a", "b", "c", "d", "e"];
const TAGS = ["t", "u", "v", "w"];
const MODES = ["m", "n"];
const OUTCOMES: readonly Outcome[] = ["a", "b", "tie", "skip"];

/** This function gives one random event. The ids come from small sets, so many events break a rule. */
function randomEvent(draw: Random, index: number): Event {
  const one = <T>(list: readonly T[]): T => list[draw.below(list.length)]!;
  // At times, an event has the id of an earlier event.
  const id = `e${String(index > 0 && draw.chance(0.05) ? draw.below(index) : index)}`;
  const at = new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString();
  const scope: Scope = draw.chance(0.5) ? { kind: "overall" } : { kind: "tag", tag: one(TAGS) };
  const makers: readonly (() => Event)[] = [
    () => ({ type: "site.added", id, at, site: one(SITES), url: `https://${one(SITES)}.example/` }),
    () => ({ type: "site.edited", id, at, site: one(SITES), url: `https://${one(SITES)}.example/` }),
    () => ({ type: "site.hidden", id, at, site: one(SITES), reason: "test" }),
    () => ({ type: "site.restored", id, at, site: one(SITES) }),
    () => ({ type: "tag.created", id, at, tag: one(TAGS), name: one(["Design", "design ", "Tools", "News", " "]), key: one(["1", "2", "3"]) }),
    () => ({ type: "tag.edited", id, at, tag: one(TAGS), name: one(["Design", "Tools", "News"]), key: one(["1", "2", null]) }),
    () => ({ type: "tag.merged", id, at, tag: one(TAGS), into: one(TAGS) }),
    () => ({ type: "tag.deleted", id, at, tag: one(TAGS) }),
    () => ({ type: "site.untagged", id, at, site: one(SITES), tag: one(TAGS) }),
    () => ({ type: "pick.undone", id, at, pick: `e${String(draw.below(index + 1))}` }),
    () => ({ type: "mode.saved", id, at, mode: one(MODES), name: one(["Fast", "fast", "Slow"]), pool: { kind: "all" }, asks: [{ kind: "overall" }, { kind: "tag", tag: one(TAGS) }] }),
    () => ({ type: "mode.deleted", id, at, mode: one(MODES) }),
  ];
  // Most logs start with some sites and tags. Without them, almost each later event breaks a rule.
  if (index < SITES.length && draw.chance(0.8)) return { type: "site.added", id, at, site: SITES[index]!, url: `https://${SITES[index]!}.example/` };
  if (index >= SITES.length && index < SITES.length + 2) return { type: "tag.created", id, at, tag: TAGS[index - SITES.length]!, name: `Tag ${String(index)}` };
  // A log of the app has more tags on sites and more picks than other events.
  if (draw.chance(0.25)) return { type: "site.tagged", id, at, site: one(SITES), tag: one(TAGS) };
  if (draw.chance(0.35)) return { type: "pick", id, at, a: one(SITES), b: one(SITES), scope, outcome: one(OUTCOMES) };
  return one(makers)();
}

/** This function gives a random log. The seed gives the same log again. */
function randomLog(seed: number): Event[] {
  const draw = random(`pairrank/log/${String(seed)}`);
  return Array.from({ length: EVENTS }, (_, index) => randomEvent(draw, index));
}

/** This function gives a plain copy of a state, for a comparison. */
function snapshot(state: State): string {
  return JSON.stringify(state, (_key, value: unknown) => (value instanceof Map || value instanceof Set ? [...value] : value));
}

/** This function runs a check on each random log. The message of a failure names the seed. */
function forEachLog(check: (events: Event[], seed: string) => void): void {
  for (let seed = 1; seed <= LOGS; seed++) check(randomLog(seed), `seed ${String(seed)}`);
}

describe("each random log", () => {
  it("has events of each type that the rules accept, and events that they refuse", () => {
    const accepted = new Set<string>();
    const codes = new Set<string>();
    forEachLog((events) => {
      const state = createState();
      for (const event of events) {
        const problem = apply(state, event);
        if (problem === undefined) accepted.add(event.type);
        else codes.add(problem.code);
      }
    });
    expect([...accepted].sort()).toEqual([
      "mode.deleted", "mode.saved", "pick", "pick.undone", "site.added", "site.edited", "site.hidden",
      "site.restored", "site.tagged", "site.untagged", "tag.created", "tag.deleted", "tag.edited", "tag.merged",
    ]);
    // Each problem of `ProblemCode`.
    expect([...codes].sort()).toEqual([
      "duplicate-event", "duplicate-key", "duplicate-name", "duplicate-site", "duplicate-tag", "duplicate-url",
      "empty-name", "hidden-site", "missing-tag", "not-hidden", "retired-tag", "same-site", "same-tag",
      "unknown-mode", "unknown-pick", "unknown-site", "unknown-tag",
    ]);
  });

  it("gives the same state after JSON and the parse of each event", () => {
    forEachLog((events, seed) => {
      const again = events.map((event) => parseEvent(JSON.parse(JSON.stringify(event))));
      expect(snapshot(replay(again).state), seed).toBe(snapshot(replay(events).state));
    });
  });

  it("does not change the state for a refused event", () => {
    forEachLog((events, seed) => {
      const state = createState();
      for (const event of events) {
        const before = snapshot(state);
        if (apply(state, event) !== undefined) expect(snapshot(state), `${seed}, ${event.id}`).toBe(before);
      }
    });
  });

  it("gives the same state and no problem without its refused events", () => {
    forEachLog((events, seed) => {
      const state = createState();
      const kept = events.filter((event) => apply(state, event) === undefined);
      const again = replay(kept);
      expect(again.problems, seed).toEqual([]);
      expect(snapshot(again.state), seed).toBe(snapshot(state));
    });
  });

  it("gives the same state when the replay stops at an event and goes on", () => {
    forEachLog((events, seed) => {
      const cut = Number(seed.slice(5)) % EVENTS;
      const { state } = replay(events.slice(0, cut));
      for (const event of events.slice(cut)) apply(state, event);
      expect(snapshot(state), seed).toBe(snapshot(replay(events).state));
    });
  });

  it("keeps the links of the state correct after each event", () => {
    forEachLog((events, seed) => {
      const state = createState();
      for (const event of events) {
        apply(state, event);
        const where = `${seed}, ${event.id}`;
        // The index of the URLs has each site one time.
        expect([...state.urls].sort(), where).toEqual([...state.sites.values()].map((site) => [site.url, site.id]).sort());
        for (const site of state.sites.values()) for (const tag of site.tags) expect(state.tags.has(tag), where).toBe(true);
        for (const tag of state.retired.keys()) expect(state.tags.has(tag), where).toBe(false);
        const names = [...state.tags.values()].map((tag) => tag.name.toLowerCase());
        expect(new Set(names).size, where).toBe(names.length);
        for (const pick of state.picks.values()) {
          expect(state.sites.has(pick.a) && state.sites.has(pick.b) && pick.a !== pick.b, where).toBe(true);
          if (pick.scope.kind === "tag") expect(state.tags.has(pick.scope.tag), where).toBe(true);
        }
      }
    });
  });

  it("puts each pick with a result in one ladder", () => {
    forEachLog((events, seed) => {
      const { state } = replay(events);
      const scopes: Scope[] = [{ kind: "overall" }, ...[...state.tags.keys()].map((tag): Scope => ({ kind: "tag", tag }))];
      const counted = scopes.flatMap((scope) => picksIn(state, scope).map((pick) => pick.id));
      const expected = [...state.picks.values()].filter((pick) => pick.outcome !== "skip").map((pick) => pick.id);
      expect(counted.sort(), seed).toEqual(expected.sort());
    });
  });
});
