import { type Random, random } from "@mark1russell7/rigor-generators";
import { type State, apply, replay } from "@pairrank/core";
import { describe, expect, it } from "vitest";
import { type Entry, type SiteList, parseSiteList, siteList } from "./format.ts";
import { type ImportPlan, planImport } from "./plan.ts";

/** The count of the random lists of each property. */
const LISTS = 200;

/** A key for the tests only: no fragment, no final slash. The app uses the key of the crawler. */
const key = (url: string): string => url.replace(/#.*$/, "").replace(/\/$/, "");

/** This function gives a random list. The addresses and the tags come from small sets, so many entries agree. */
function randomList(draw: Random): SiteList {
  const one = <T>(list: readonly T[]): T => list[draw.below(list.length)]!;
  const entries = Array.from({ length: draw.below(12) }, (): Entry => ({
    url: `https://${one(["a", "b", "c", "d", "e", "f"])}.example${one(["", "/", "/#top", "/page"])}`,
    ...(draw.chance(0.5) ? { title: one(["One", "Two", ""]) } : {}),
    ...(draw.chance(0.6) ? { tags: Array.from({ length: draw.below(4) }, () => one(["Design", "design", " Design ", "Tools", "News", " "])) } : {}),
    ...(draw.chance(0.5) ? { dated: `20${String(10 + draw.below(16))}-01-01T00:00:00Z` } : {}),
  }));
  return siteList("test", entries);
}

/** This function imports a list into a state, and gives the plan. Each event must obey the rules of the log. */
function importInto(state: State, list: SiteList, name: string): ImportPlan {
  let n = 0;
  const plan = planImport(state, list, { key, id: () => `${name}-${String(++n)}`, at: "2026-12-01T12:00:00Z" });
  for (const event of plan.events) expect(apply(state, event), name).toBeUndefined();
  return plan;
}

/** This function gives the folded names of the tags of each site, by the key of the site. */
function tagsByKey(state: State): Map<string, string[]> {
  return new Map([...state.sites.values()].map((site) => [key(site.url), [...site.tags].map((tag) => state.tags.get(tag)!.name.toLowerCase()).sort()]));
}

/** This function gives the tags that the lists ask for, by the key of the address. It is the plain rule of the import. */
function askedTags(...lists: readonly SiteList[]): Map<string, string[]> {
  const asked = new Map<string, Set<string>>();
  for (const { url, tags = [] } of lists.flatMap((list) => list.sites)) {
    const names = asked.get(key(url)) ?? new Set<string>();
    for (const tag of tags) if (tag.trim() !== "") names.add(tag.trim().toLowerCase());
    asked.set(key(url), names);
  }
  return new Map([...asked].map(([url, names]) => [url, [...names].sort()]));
}

/** This function runs a check on two random lists for each seed. The message of a failure names the seed. */
function forEachPair(check: (first: SiteList, second: SiteList, seed: string) => void): void {
  for (let seed = 1; seed <= LISTS; seed++) {
    const draw = random(`pairrank/import/${String(seed)}`);
    check(randomList(draw), randomList(draw), `seed ${String(seed)}`);
  }
}

describe("each random import", () => {
  it("gives one site for each key, with the tags of each of its entries", () => {
    forEachPair((first, second, seed) => {
      const { state } = replay([]);
      importInto(state, first, "first");
      importInto(state, second, "second");
      expect(tagsByKey(state), seed).toEqual(askedTags(first, second));
      expect(state.sites.size, seed).toBe(askedTags(first, second).size);
    });
  });

  it("changes nothing the second time", () => {
    forEachPair((first, _second, seed) => {
      const { state } = replay([]);
      importInto(state, first, "first");
      const again = importInto(state, first, "again");
      expect(again.events, seed).toEqual([]);
      expect(again.report, seed).toMatchObject({ added: 0, tagged: 0, tagsCreated: [] });
    });
  });

  it("counts each entry one time, and each event in the report", () => {
    forEachPair((first, second, seed) => {
      const { state } = replay([]);
      importInto(state, first, "first");
      const { events, report } = importInto(state, second, "second");
      const count = (type: string): number => events.filter((event) => event.type === type).length;
      expect(report.added + report.merged + report.existing, seed).toBe(second.sites.length);
      expect([count("site.added"), count("site.tagged"), count("tag.created")], seed).toEqual([report.added, report.tagged, report.tagsCreated.length]);
    });
  });

  it("gives each new site the earliest date and the first title of its entries", () => {
    forEachPair((first, _second, seed) => {
      const { state } = replay([]);
      importInto(state, first, "first");
      for (const site of state.sites.values()) {
        const entries = first.sites.filter((entry) => key(entry.url) === key(site.url));
        expect(site.dated, seed).toBe(entries.flatMap((entry) => entry.dated ?? []).sort()[0]);
        expect(site.title, seed).toBe(entries.find((entry) => entry.title !== undefined)?.title);
      }
    });
  });

  it("reads each list again from its JSON with no problem", () => {
    forEachPair((first, _second, seed) => {
      expect(parseSiteList(JSON.parse(JSON.stringify(first))), seed).toEqual({ list: first, problems: [] });
    });
  });
});
