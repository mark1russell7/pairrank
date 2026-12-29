/**
 * The sessions of the captures, with fake sessions of Electron. The fake window loads its page through the proxy of its
 * session, as Chromium does, and the servers of the trap are real. The check `src/e2e/capture.e2e.ts` does the same in
 * Electron.
 */
import { type CaptureTrap, POLICY_OFF, captureTrap, loadThrough } from "@pairrank/host/testing";
import { publicCapture } from "@pairrank/host/pictures";
import type { CaptureResult } from "@pairrank/surfaces";
import type { Session } from "electron";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type WindowCapture, policyCapture } from "./capture-session.ts";

interface FakeCookie {
  readonly name: string;
  readonly value: string;
  readonly [key: string]: unknown;
}

/** A fake of a session of Electron: its proxy, its cookies and its calls. */
class FakeSession {
  readonly calls: string[] = [];
  readonly jar: FakeCookie[] = [];
  readonly options: unknown;
  proxy = "";
  bypass = "";
  constructor(options?: unknown) {
    this.options = options;
  }
  readonly cookies = {
    get: async (filter: object): Promise<FakeCookie[]> => (this.calls.push(`cookies ${JSON.stringify(filter)}`), [...this.jar]),
    set: async (cookie: FakeCookie): Promise<void> => {
      if (cookie.name === "bad") throw new Error("The cookie is not valid.");
      this.jar.push(cookie);
    },
  };
  on(event: string): void {
    this.calls.push(event);
  }
  setPermissionRequestHandler(): void {
    this.calls.push("request handler");
  }
  setPermissionCheckHandler(): void {
    this.calls.push("check handler");
  }
  async setProxy({ proxyRules, proxyBypassRules }: { proxyRules: string; proxyBypassRules: string }): Promise<void> {
    this.proxy = proxyRules;
    this.bypass = proxyBypassRules;
  }
  async resolveProxy(url: string): Promise<string> {
    const loopback = ["127.0.0.1", "localhost"].includes(new URL(url).hostname);
    return ignoresProxy || (loopback && this.bypass !== "<-loopback>") ? "DIRECT" : `PROXY ${new URL(this.proxy).host}`;
  }
  async closeAllConnections(): Promise<void> {}
  async clearData(): Promise<void> {
    if (keepsData) throw new Error("The data stays.");
    this.jar.length = 0;
  }
}

let ignoresProxy = false;
let keepsData = false;
const { sessions } = vi.hoisted(() => ({ sessions: new Map<string, FakeSession>() }));
vi.mock("electron", () => ({
  session: {
    fromPartition: (partition: string, options: unknown) => {
      const made = sessions.get(partition) ?? new FakeSession(options);
      sessions.set(partition, made);
      return made;
    },
  },
}));

const SIZE = { w: 100, h: 50 };
const PICTURE = "data:image/jpeg;base64,/9j/";
const signal = new AbortController().signal;
/** The cookies that the session of the last window had during its load. */
let sent: FakeCookie[] = [];
const partitions: string[] = [];
const logged: string[] = [];
const browser: WindowCapture = async (url, _size, _signal, partition): Promise<CaptureResult> => {
  const own = sessions.get(partition);
  if (own === undefined) throw new Error("no session");
  partitions.push(partition);
  sent = [...own.jar];
  const page = await loadThrough(own.proxy, url);
  return { ok: true, picture: PICTURE, title: String(page.status), url: page.url };
};

let trap: CaptureTrap;
let sites: FakeSession;
beforeAll(async () => {
  trap = await captureTrap();
});
afterAll(() => trap.close());
beforeEach(() => {
  sessions.clear();
  sites = new FakeSession();
  partitions.length = 0;
  logged.length = 0;
  ignoresProxy = false;
  keepsData = false;
});

/** This function makes the capture of the app. One capture of the app keeps its sessions. */
function appCapture(allow: readonly string[] = trap.allow) {
  const run = policyCapture(browser, () => sites as unknown as Session, (message) => logged.push(message));
  return (url: string) => publicCapture(run, { resolve: trap.resolver(), allow })(url, SIZE, signal);
}

describe("policyCapture", () => {
  it("captures a public page in a session in memory that refuses permissions and downloads", async () => {
    expect(await appCapture()(trap.safe)).toEqual({ ok: true, picture: PICTURE, title: "200", url: trap.safe });
    const own = sessions.get("captures-1");
    expect(own?.options).toEqual({ cache: false });
    expect(own?.calls).toEqual(["request handler", "check handler", "will-download"]);
  });

  it("reaches no local server by a redirect, a part of the page or a second DNS answer", async () => {
    const capture = appCapture();
    for (const { name, url, part } of trap.cases) {
      const before = trap.reached();
      expect(await capture(url), name).toMatchObject(part ? { ok: true, url } : { ok: false, reason: "network", detail: expect.stringContaining("which is not public") });
      expect(trap.reached() - before, name).toBe(0);
    }
  });

  it("reaches the local server in each case with the policy off, so the cases are real", async () => {
    const capture = appCapture(POLICY_OFF);
    for (const { name, url } of trap.cases) {
      const before = trap.reached();
      await capture(url);
      expect(trap.reached() - before, name).toBeGreaterThan(0);
    }
  });

  it("loads nothing when the session does not use the proxy", async () => {
    ignoresProxy = true;
    await expect(appCapture()(trap.safe)).rejects.toThrow("The window of the capture does not use the policy proxy (DIRECT), so the app takes no picture.");
    expect(partitions).toEqual([]);
  });

  it("gives the cookies of each host to the capture, and changes no cookie of the site view", async () => {
    const login = { name: "login", value: "1", domain: ".site.example", hostOnly: false, path: "/", secure: true, httpOnly: true, sameSite: "lax", expirationDate: 9 };
    sites.jar.push(login, { name: "own", value: "2", domain: "www.site.example", hostOnly: true, path: "/a", sameSite: "strict" }, { name: "bad", value: "", sameSite: "lax" });
    await appCapture()(trap.safe);
    const { hostOnly: _hostOnly, ...copied } = login;
    expect(sent).toEqual([
      { url: "https://site.example/", ...copied },
      { url: "http://www.site.example/a", name: "own", value: "2", path: "/a", sameSite: "strict" },
    ]);
    expect(sites.calls).toEqual(["cookies {}"]);
    expect(sites.jar).toHaveLength(3);
  });

  it("gives each capture that operates its own session, and uses a clean session again", async () => {
    const capture = appCapture();
    await Promise.all([capture(trap.safe), capture(trap.safe)]);
    expect([...partitions].sort()).toEqual(["captures-1", "captures-2"]);
    await new Promise((done) => setTimeout(done, 10));
    await capture(trap.safe);
    expect(sessions.size).toBe(2);
    expect(sessions.get("captures-1")?.jar).toEqual([]);
  });

  it("does not use a session again when its data stays", async () => {
    keepsData = true;
    const capture = appCapture();
    await capture(trap.safe);
    await new Promise((done) => setTimeout(done, 10));
    await capture(trap.safe);
    expect(partitions).toEqual(["captures-1", "captures-2"]);
    expect(logged[0]).toBe("the data of the session captures-1 stays until the app stops: The data stays.");
  });
});
