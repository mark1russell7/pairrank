/**
 * The lock of a site, as one state machine. Each new site starts locked. The redirects of its first load go on. After
 * that load, a locked site cannot go to another page. The first load ends at a press of the person, or after `SETTLE_MS`
 * with no load of a page. The frames of a page (`iframeSurface`) and the views of the desktop app use this machine.
 *
 * `SITE_LOCK` is the machine as data, in the format of `@mark1russell7/algebra`. `siteLock` operates one instance of it.
 */
import { type Machine, transitionOn } from "@mark1russell7/algebra";
import { type Clock, realClock } from "@mark1russell7/algebra/clock";
import { runMachine } from "@mark1russell7/algebra/run";
import { SETTLE_MS } from "./surface.ts";

/** The states of the lock: the site is locked or not, and its first load continues or ended. */
export type LockState = "first-load" | "locked" | "first-load-unlocked" | "unlocked";

/** The events that the owner of a lock sends to it. */
export type LockEvent =
  /** The slot shows a new site. It starts locked. */
  | "show"
  /** The person, or the lock, starts a load in the slot, for example a return to the site. Its redirects go on. */
  | "visit"
  /** A load of a page ended. The quiet time starts again. */
  | "loaded"
  /** The person pressed a key, a mouse button or a finger in the site. */
  | "press"
  | "lock"
  | "unlock";

/** The things that a site asks for: another page (`navigate`), or a new window (`window`). */
export type SiteAsk = "navigate" | "window";

/** The lock of a site, as data. A transition on `navigate` or on `window` is a stop: the site does not get the thing. */
export const SITE_LOCK: Machine = {
  format: "mark1russell7.machine/1",
  id: "pairrank.site-lock",
  title: "The lock of a site",
  layer: "self",
  version: "1.0.0",
  sources: [{ ref: "packages/surfaces/src/lock.ts", rung: "implemented" }],
  states: {
    "first-load": { initial: true, note: "The site is locked, and the redirects of its first load go on." },
    locked: { note: "The first load ended, so the site stays on its page." },
    "first-load-unlocked": { note: "The person unlocked the site in its first load." },
    unlocked: { note: "The first load ended, and the site can navigate." },
  },
  events: {
    show: { kind: "app" },
    visit: { kind: "app" },
    loaded: { kind: "app" },
    press: { kind: "app" },
    lock: { kind: "app" },
    unlock: { kind: "app" },
    navigate: { kind: "app" },
    window: { kind: "app" },
    wait: { kind: "local", note: "A page of the first load ended, so the quiet time starts again." },
    quiet: { kind: "timer" },
  },
  knobs: { settle: { key: "SETTLE_MS", scope: "site", unit: "ms", default: SETTLE_MS } },
  timers: {
    settle: { duration: { knob: "settle", unit: "ms" }, arms: ["wait"], cancels: ["show", "visit", "press"], fires: "quiet" },
  },
  transitions: [
    { id: "show", from: "*", to: "first-load", on: "show" },
    { id: "visit.locked", from: "locked", to: "first-load", on: "visit" },
    { id: "visit.unlocked", from: "unlocked", to: "first-load-unlocked", on: "visit" },
    { id: "page.locked", from: "first-load", to: "first-load", on: "loaded", emits: ["wait"] },
    { id: "page.unlocked", from: "first-load-unlocked", to: "first-load-unlocked", on: "loaded", emits: ["wait"] },
    { id: "hold.locked", from: "first-load", to: "locked", on: ["press", "quiet"] },
    { id: "hold.unlocked", from: "first-load-unlocked", to: "unlocked", on: ["press", "quiet"] },
    { id: "unlock.first-load", from: "first-load", to: "first-load-unlocked", on: "unlock" },
    { id: "unlock", from: "locked", to: "unlocked", on: "unlock" },
    { id: "lock.first-load", from: "first-load-unlocked", to: "first-load", on: "lock" },
    { id: "lock", from: "unlocked", to: "locked", on: "lock" },
    { id: "stop.page", from: "locked", to: "locked", on: "navigate" },
    { id: "stop.window", from: "locked", to: "locked", on: "window" },
    { id: "stop.window.first-load", from: "first-load", to: "first-load", on: "window" },
  ],
};

/** This function tells if the lock stops a thing that the site asks for in a state. */
export function lockStops(state: LockState, ask: SiteAsk): boolean {
  return transitionOn(SITE_LOCK, state, ask) !== undefined;
}

/** The options of `siteLock`. */
export interface SiteLockOptions {
  /**
   * The clock of the quiet time. The default is `realClock`. The lock also reads the time before each event and each read
   * of its state. Thus a timer that comes late, or a clock with no timers, changes no decision.
   */
  readonly clock?: Clock;
  /** This function tells if the site loads a page at this time. Then the end of the quiet time does not end the first load. */
  readonly loading?: () => boolean;
  /** The lock starts this function when a first load ends. */
  readonly held?: () => void;
}

/** The lock of one site. */
export interface SiteLock {
  readonly state: LockState;
  /** The person did not unlock the site. */
  readonly locked: boolean;
  /** This method gives an event to the lock. */
  send(event: LockEvent): void;
  /** This method stops the timer of the lock. The lock does nothing after it. */
  stop(): void;
}

/** This function starts the lock of a site, in the state `first-load`. */
export function siteLock({ clock = realClock, loading = () => false, held }: SiteLockOptions = {}): SiteLock {
  /** The quiet time that the lock waits for. */
  let wait: { readonly at: number; end(): void } | undefined;
  const run = runMachine(SITE_LOCK, {
    clock: {
      now: () => clock.now(),
      after(ms, fire) {
        const drop = (): void => {
          if (wait === own) wait = undefined;
          cancel();
        };
        const own = {
          at: clock.now() + ms,
          end: (): void => {
            drop();
            // The end of the open load starts the quiet time again
            if (!loading()) fire();
          },
        };
        const cancel = clock.after(ms, own.end);
        wait = own;
        return drop;
      },
    },
    onTransition: ({ on }) => {
      if (on === "press" || on === "quiet") held?.();
    },
  });
  /** This function ends a quiet time that is over, when its timer did not come. */
  const settle = (): void => {
    if (wait !== undefined && clock.now() >= wait.at) wait.end();
  };
  const state = (): LockState => {
    settle();
    return run.state as LockState;
  };
  return {
    get state() {
      return state();
    },
    get locked() {
      const now = state();
      return now === "locked" || now === "first-load";
    },
    send(event) {
      settle();
      run.send(event);
    },
    stop: () => run.stop(),
  };
}
