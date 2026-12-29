/**
 * This script reads the safety rules of the built main process: `node src/e2e/built-rules.ts <build folder>`. It loads
 * `main/main.js` of the folder with `fake-electron.ts` in the place of `electron`. Then it acts as the page and as the
 * sites. It prints the decisions of the app as one line of JSON. The test `index.test.ts` compares the line with the
 * rules of `@mark1russell7/desktop`.
 */
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as fake from "./fake-electron.ts";
import { DOWNLOAD, LOAD_CODES, SITE_TARGETS, WINDOW_TARGETS } from "./rule-cases.ts";

const build = resolve(process.argv[2] ?? "build");
const url = new URL("./fake-electron.ts", import.meta.url).href;
registerHooks({ resolve: (name, context, next) => (name === "electron" ? { url, shortCircuit: true } : next(name, context)) });

process.argv.push("--smoke");
await import(pathToFileURL(join(build, "main", "main.js")).href);
// The app starts in the promise of `whenReady`
await new Promise((done) => setTimeout(done, 0));

const [window] = fake.windows;
const handler = fake.handlers.get("app");
if (window === undefined || handler === undefined) throw new Error(`The app made no window or no page scheme. Its exit codes: ${fake.exits.join(", ")}`);

/** This function gives the reply of the page scheme to an address. */
const reply = async (address: string): Promise<{ status: number; type: string | null; policy: string | null }> => {
  const { status, headers } = await handler(new Request(address));
  return { status, type: headers.get("content-type"), policy: headers.get("content-security-policy") };
};

/** This function gives the decisions of a session: the permissions, and a download. */
const sessionRules = (session: fake.FakeSession): Record<string, unknown> => {
  let granted: boolean | undefined;
  session.request?.(undefined, "media", (answer) => (granted = answer));
  let cancelled = false;
  const download = fake.decide(session, DOWNLOAD, { cancel: () => (cancelled = true) });
  return { request: granted, check: session.check?.(), download, cancelled };
};

// The page shows a site for each code of a failed load, and the app tells the reason of the failure
const surface = window.webContents.posted.find(({ channel }) => channel === "ports")?.ports[1];
if (surface === undefined) throw new Error("The page got no ports.");
const reasons: Record<string, string | null> = {};
let reason: string | null = null;
surface.on("message", ({ data }: { data: { type: string; reason?: string } }) => {
  if (data.type === "failed") reason = data.reason ?? null;
});
for (const [index, code] of LOAD_CODES.entries()) {
  reason = null;
  surface.postMessage({ type: "show", slot: "a", load: index + 1, url: "https://a.example/" });
  fake.views[0]?.webContents.emit("did-fail-load", {}, code, "a fault", "https://a.example/", true);
  reasons[code] = reason;
}
const [view] = fake.views;
if (view === undefined) throw new Error("The app made no view for a site.");

const rules = {
  page: fake.loaded,
  schemes: fake.schemes,
  window: {
    options: window.options,
    navigation: Object.fromEntries(WINDOW_TARGETS.map((target) => [target, fake.decide(window.webContents, "will-navigate", target)])),
    open: window.webContents.openWindow?.({ url: "https://a.example/", disposition: "new-window" }),
    webview: fake.decide(window.webContents, "will-attach-webview"),
  },
  replies: { page: await reply("app://page/index.html"), outside: await reply("app://page/..%2Fmain%2Fmain.js"), host: await reply("app://other/index.html") },
  site: {
    options: view.options,
    // The first load of the view still runs, so the lock lets each web address go
    navigation: Object.fromEntries(SITE_TARGETS.map((target) => [target, fake.decide(view.webContents, "will-navigate", target)])),
    open: view.webContents.openWindow?.({ url: "file:///etc/passwd", disposition: "new-window" }),
    webview: fake.decide(view.webContents, "will-attach-webview"),
  },
  sessions: { page: sessionRules(window.webContents.session), sites: sessionRules(view.webContents.session) },
  reasons,
};
// The timers and the store of the app would hold the process, so it exits after the write of the line
process.stdout.write(`${JSON.stringify(rules)}\n`, () => process.exit(0));
