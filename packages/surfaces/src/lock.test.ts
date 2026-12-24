import { type Transition, machineProblems } from "@mark1russell7/algebra";
import { type Clock, fakeClock } from "@mark1russell7/algebra/clock";
import { replay } from "@mark1russell7/algebra/replay";
import { runMachine } from "@mark1russell7/algebra/run";
import { describe, expect, it, vi } from "vitest";
import { type LockEvent, type LockState, SITE_LOCK, type SiteLock, lockStops, siteLock } from "./lock.ts";
import { SETTLE_MS } from "./surface.ts";

const STATES = Object.keys(SITE_LOCK.states) as LockState[];

/** This function gives a lock on a fake clock. */
function setup(loading?: () => boolean) {
  const clock = fakeClock();
  const held = vi.fn();
  return { clock, held, lock: siteLock({ clock, held, ...(loading === undefined ? {} : { loading }) }) };
}

/** This function tells if the lock stops a change of the page at this time. */
const stopsPage = (lock: SiteLock): boolean => lockStops(lock.state, "navigate");

describe("SITE_LOCK", () => {
  it("has no problem of consistency, and a quiet time of 2,000 ms", () => {
    expect(machineProblems(SITE_LOCK)).toEqual([]);
    expect(SITE_LOCK.knobs["settle"]?.default).toBe(2_000);
    expect(SETTLE_MS).toBe(2_000);
  });

  it("stops another page only in the state locked, and a new window in each locked state", () => {
    expect(STATES.filter((state) => lockStops(state, "navigate"))).toEqual(["locked"]);
    expect(STATES.filter((state) => lockStops(state, "window"))).toEqual(["first-load", "locked"]);
  });

  it("gives a record that replays against the document", async () => {
    const clock = fakeClock();
    const trace: Transition[] = [];
    const run = runMachine(SITE_LOCK, { clock, onTransition: (transition) => trace.push(transition) });
    for (const event of ["loaded", "unlock", "loaded"]) run.send(event);
    await clock.advance(SETTLE_MS);
    for (const event of ["lock", "navigate", "visit", "press", "show"]) run.send(event);
    expect(trace.map((each) => each.to)).toEqual([
      "first-load",
      "first-load-unlocked",
      "first-load-unlocked",
      "unlocked",
      "locked",
      "locked",
      "first-load",
      "locked",
      "first-load",
    ]);
    expect(replay(SITE_LOCK, trace)).toEqual([]);
  });
});

describe("siteLock", () => {
  it("lets each redirect of the first load go, and stops a later page of a locked site", async () => {
    const { clock, held, lock } = setup();
    expect([lock.locked, stopsPage(lock)]).toEqual([true, false]);
    // A slow page has no end yet, so the quiet time did not start
    await clock.advance(10 * SETTLE_MS);
    expect(stopsPage(lock)).toBe(false);
    for (let redirect = 0; redirect < 3; redirect += 1) {
      lock.send("loaded");
      await clock.advance(SETTLE_MS - 1);
      expect(stopsPage(lock), `redirect ${redirect}`).toBe(false);
    }
    expect(held).not.toHaveBeenCalled();
    await clock.advance(1);
    expect(stopsPage(lock)).toBe(true);
    expect(held).toHaveBeenCalledTimes(1);
    // The rule holds for each later page, and a later load starts no new quiet time
    lock.send("loaded");
    expect([stopsPage(lock), clock.pending]).toEqual([true, 0]);
    await clock.advance(10 * SETTLE_MS);
    expect(stopsPage(lock)).toBe(true);
  });

  it("ends the first load at a press, with no wait", () => {
    const { clock, held, lock } = setup();
    lock.send("loaded");
    lock.send("press");
    lock.send("press");
    expect([stopsPage(lock), held.mock.calls.length, clock.pending]).toEqual([true, 1, 0]);
  });

  it("lets an unlocked site go, and stops it again after a lock with no new first load", async () => {
    const { clock, lock } = setup();
    lock.send("loaded");
    lock.send("unlock");
    // The quiet time of the first load goes on
    await clock.advance(SETTLE_MS);
    expect([lock.state, stopsPage(lock)]).toEqual(["unlocked", false]);
    lock.send("lock");
    expect(stopsPage(lock)).toBe(true);
  });

  it("starts a first load again at a return to the site, and keeps the choice of the person", () => {
    const { lock } = setup();
    lock.send("press");
    lock.send("visit");
    expect(lock.state).toBe("first-load");
    lock.send("unlock");
    lock.send("press");
    lock.send("visit");
    expect(lock.state).toBe("first-load-unlocked");
  });

  it("locks each new site, and drops the quiet time of the last site", async () => {
    const { clock, lock } = setup();
    lock.send("unlock");
    lock.send("loaded");
    lock.send("show");
    expect([lock.state, clock.pending]).toEqual(["first-load", 0]);
    await clock.advance(SETTLE_MS);
    expect(lock.state).toBe("first-load");
  });

  it("does not end the first load while the site loads, and waits for the end of that load", async () => {
    let loading = true;
    const { clock, lock } = setup(() => loading);
    lock.send("loaded");
    await clock.advance(5 * SETTLE_MS);
    expect(lock.state).toBe("first-load");
    loading = false;
    lock.send("loaded");
    await clock.advance(SETTLE_MS);
    expect(lock.state).toBe("locked");
  });

  it("reads the time when a timer comes late, or when the clock has no timers", () => {
    const late = setup();
    late.lock.send("loaded");
    late.clock.block(SETTLE_MS);
    expect(late.lock.state).toBe("locked");

    let now = 0;
    const timeless: Clock = { now: () => now, after: () => () => undefined };
    const lock = siteLock({ clock: timeless });
    lock.send("loaded");
    now = SETTLE_MS - 1;
    expect(lock.state).toBe("first-load");
    now = SETTLE_MS;
    expect(lock.state).toBe("locked");
  });

  it("does nothing after a stop", async () => {
    const { clock, held, lock } = setup();
    lock.send("loaded");
    lock.stop();
    lock.send("press");
    await clock.advance(SETTLE_MS);
    expect([lock.state, held.mock.calls.length, clock.pending]).toEqual(["first-load", 0, 0]);
  });

  it("agrees with the plain rule of two flags for each sequence of 5 steps", () => {
    type Step = LockEvent | number;
    const steps: readonly Step[] = ["show", "visit", "loaded", "press", "lock", "unlock", 1, SETTLE_MS - 1];
    let checked = 0;
    const walk = (path: readonly Step[]): void => {
      if (path.length < 5) {
        for (const step of steps) walk([...path, step]);
        return;
      }
      let now = 0;
      const lock = siteLock({ clock: { now: () => now, after: () => () => undefined } });
      // The plain rule: a flag for the lock, a flag for the end of the first load, and the end of the quiet time
      const rule = { locked: true, armed: false, due: Number.POSITIVE_INFINITY };
      for (const step of path) {
        if (typeof step === "number") now += step;
        else lock.send(step);
        if (step === "show") Object.assign(rule, { locked: true, armed: false, due: Number.POSITIVE_INFINITY });
        else if (step === "visit") Object.assign(rule, { armed: false, due: Number.POSITIVE_INFINITY });
        else if (step === "loaded" && !rule.armed) rule.due = now + SETTLE_MS;
        else if (step === "press") rule.armed = true;
        else if (step === "lock" || step === "unlock") rule.locked = step === "lock";
        if (now >= rule.due) rule.armed = true;
        if (lock.locked !== rule.locked || stopsPage(lock) !== (rule.locked && rule.armed)) expect.fail(`${path.join(", ")}: ${lock.state} is not ${JSON.stringify(rule)}`);
        checked += 1;
      }
    };
    walk([]);
    expect(checked).toBe(5 * steps.length ** 5);
  });
});
