import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CONTENT_SECURITY_POLICY,
  PAGE_SCHEME_PRIVILEGES,
  PAGE_URL,
  allowsNavigation,
  allowsSiteNavigation,
  failureOf,
  siteViewPreferences,
  windowOptions,
} from "@mark1russell7/desktop";
import { build } from "tsdown";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import configs from "../tsdown.config.ts";
import { LOAD_CODES, SITE_TARGETS, WINDOW_TARGETS } from "./e2e/rule-cases.ts";
import { APP_WINDOW, SITE_PARTITION, armsLock, navigationOf, restrictSession, tabAfterClose, viewBounds } from "./index.ts";

/** The preferences that each window and view must have. A weaker value in the app or in the shared package is a fault. */
const SAFE = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
};

/** This function gives the decision of a rule for each address. */
const decisions = (targets: readonly string[], allows: (target: string) => boolean): Record<string, string> =>
  Object.fromEntries(targets.map((target) => [target, allows(target) ? "allow" : "refuse"]));

/** The rules of the built app, from `e2e/built-rules.ts`. */
interface BuiltRules {
  readonly page: readonly string[];
  readonly schemes: readonly unknown[];
  readonly window: { readonly options: unknown; readonly navigation: unknown; readonly open: unknown; readonly webview: unknown };
  readonly replies: Readonly<Record<string, { readonly status: number; readonly type: string | null; readonly policy: string | null }>>;
  readonly site: { readonly options: unknown; readonly navigation: unknown; readonly open: unknown; readonly webview: unknown };
  readonly sessions: Readonly<Record<string, unknown>>;
  readonly reasons: unknown;
}

describe("the built app", () => {
  let folder: string;
  let rules: BuiltRules;

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "pairrank-built-"));
    // The build of `pnpm build`, with a different output folder
    const main = configs.find(({ outDir }) => outDir === "build/main");
    if (main === undefined) throw new Error("tsdown.config.ts has no build of the main process.");
    await build({ ...main, cwd: fileURLToPath(new URL("..", import.meta.url)), config: false, logLevel: "error", sourcemap: false, outDir: join(folder, "main") });
    mkdirSync(join(folder, "page"));
    copyFileSync(new URL("../page/index.html", import.meta.url), join(folder, "page", "index.html"));
    const env: NodeJS.ProcessEnv = { ...process.env, FAKE_APP_DATA: join(folder, "data") };
    // The address of a page server of the person does not change the test
    delete env["PAGE_URL"];
    const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL("./e2e/built-rules.ts", import.meta.url)), folder], { encoding: "utf8", env, timeout: 60_000 });
    if (status !== 0) throw new Error(`The built app gave no rules (${String(status)}): ${stderr}`);
    rules = JSON.parse(stdout.trimEnd().split("\n").at(-1) ?? "") as BuiltRules;
  }, 120_000);

  afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

  it("opens its window with the options of the shared package, and with no weaker rule", () => {
    const preload = join(folder, "preload", "preload.cjs");
    expect(rules.window.options).toEqual(windowOptions(preload, APP_WINDOW));
    expect(rules.window.options).toEqual({ width: 1400, height: 900, minWidth: 720, minHeight: 480, title: "pairrank", show: false, webPreferences: { preload, ...SAFE } });
  });

  it("keeps its window at the origin of the page, with no new window and no webview", () => {
    expect(rules.page).toEqual([PAGE_URL]);
    expect(rules.window.navigation).toEqual(decisions(WINDOW_TARGETS, (target) => allowsNavigation(PAGE_URL, target)));
    expect(rules.window.navigation).toEqual(decisions(WINDOW_TARGETS, (target) => target === "app://page/settings.html"));
    expect(rules.window).toMatchObject({ open: { action: "deny" }, webview: "refuse" });
  });

  it("serves its page with the policy of the shared package, and serves no file out of the folder", () => {
    expect(rules.schemes).toEqual([PAGE_SCHEME_PRIVILEGES]);
    expect(rules.replies["page"]).toEqual({ status: 200, type: expect.stringContaining("text/html"), policy: CONTENT_SECURITY_POLICY });
    expect(rules.replies["page"]?.policy?.split("; ")).toEqual(["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"]);
    expect([rules.replies["outside"]?.status, rules.replies["host"]?.status]).toEqual([404, 404]);
  });

  it("gives a site the view of the shared package: no preload script, a sandbox and its own session", () => {
    expect(rules.site.options).toEqual({ webPreferences: siteViewPreferences(SITE_PARTITION) });
    expect(rules.site.options).toEqual({ webPreferences: { partition: "persist:sites", ...SAFE } });
    expect(rules.site.navigation).toEqual(decisions(SITE_TARGETS, allowsSiteNavigation));
    expect(rules.site.navigation).toEqual(decisions(SITE_TARGETS, (target) => /^https?:/.test(target)));
    expect(rules.site).toMatchObject({ open: { action: "deny" }, webview: "refuse" });
  });

  it("refuses each permission and each download, in the session of the page and of the sites", () => {
    const refused = { request: false, check: false, download: "refuse", cancelled: true };
    expect(rules.sessions).toEqual({ page: refused, sites: refused });
  });

  it("tells the reason of a failed load as the shared package does", () => {
    expect(rules.reasons).toEqual(Object.fromEntries(LOAD_CODES.map((code) => [code, failureOf(code) ?? null])));
    expect(rules.reasons).toEqual({ "-3": null, "-7": "timeout", "-118": "timeout", "-27": "refused", "-102": "refused", "-105": "network", "-200": "network", "-999": "network" });
  });
});

describe("the views of the sites", () => {
  it("let the redirects of the first load go, and then block each navigation of a locked slot", () => {
    const next = "https://a.example/next";
    expect(navigationOf(next, "first-load")).toBe("allow");
    expect(navigationOf(next, "locked")).toBe("block");
    expect(navigationOf(next, "unlocked")).toBe("allow");
    expect(navigationOf(next, "first-load-unlocked")).toBe("allow");
    // A target that is not a web address is refused, locked or not
    for (const lock of ["locked", "first-load", "unlocked", "first-load-unlocked"] as const) expect(navigationOf("file:///C:/secret.txt", lock), lock).toBe("refuse");
  });

  it("arm the lock at a press of the person, and not at a move or a scroll", () => {
    for (const type of ["mouseDown", "rawKeyDown", "keyDown", "touchStart", "gestureTapDown", "pointerDown"]) expect(armsLock(type), type).toBe(true);
    for (const type of ["mouseMove", "mouseEnter", "mouseWheel", "mouseUp", "keyUp", "gestureScrollBegin", "undefined"]) expect(armsLock(type), type).toBe(false);
  });

  it("show the tab before a closed open tab, and keep the site tab", () => {
    expect(tabAfterClose([0, 3, 5], 5, 5)).toBe(3);
    expect(tabAfterClose([0, 3, 5], 3, 3)).toBe(0);
    expect(tabAfterClose([0, 3, 5], 5, 3)).toBe(5);
    expect(tabAfterClose([0, 3, 5], 3, 0)).toBe(3);
    expect(tabAfterClose([0, 3], 3, 9)).toBe(3);
  });

  it("round each edge of a box, so two boxes that touch still touch", () => {
    expect(viewBounds({ x: 8.4, y: 44.6, w: 600.4, h: 700 }, 1)).toEqual({ x: 8, y: 45, width: 601, height: 700 });
    const left = viewBounds({ x: 0.5, y: 0, w: 300.3, h: 10 }, 1);
    const right = viewBounds({ x: 300.8, y: 0, w: 300, h: 10 }, 1);
    expect(left.x + left.width).toBe(right.x);
    expect(viewBounds({ x: 3.2, y: 0, w: 0.1, h: 0 }, 1)).toEqual({ x: 3, y: 0, width: 0, height: 0 });
  });

  it("scale a box of the page by its zoom before the rounding (B4)", () => {
    // At 125%, a slot of 400 by 300 CSS pixels at (10, 44) covers 500 by 375 pixels of the window at (12.5, 55)
    expect(viewBounds({ x: 10, y: 44, w: 400, h: 300 }, 1.25)).toEqual({ x: 13, y: 55, width: 500, height: 375 });
    expect(viewBounds({ x: 10, y: 44, w: 400, h: 300 }, 0.9)).toEqual({ x: 9, y: 40, width: 360, height: 270 });
    // Two slots that touch still touch at a zoom
    const left = viewBounds({ x: 0, y: 0, w: 333.3, h: 10 }, 1.1);
    const right = viewBounds({ x: 333.3, y: 0, w: 333.3, h: 10 }, 1.1);
    expect(left.x + left.width).toBe(right.x);
    expect(() => viewBounds({ x: 0, y: 0, w: 1, h: 1 }, Number.NaN)).toThrow(RangeError);
  });
});

describe("restrictSession", () => {
  it("refuses each permission and each download", () => {
    const events: string[] = [];
    const answers: boolean[] = [];
    restrictSession({
      on: (event) => events.push(event),
      setPermissionRequestHandler: (handler) => handler(undefined, "media", (granted) => answers.push(granted)),
      setPermissionCheckHandler: (handler) => answers.push(handler()),
    });
    expect([answers, events]).toEqual([[false, false], ["will-download"]]);
  });
});
