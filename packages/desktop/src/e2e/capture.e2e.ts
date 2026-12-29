/**
 * The capture check of the desktop app. It is a main process of Electron with no page. It captures local sites in
 * windows off the screen, and examines each result:
 *
 * - A page gives a JPEG picture with the color of the page, its title and its address after a redirect.
 * - A closed port gives the reason `refused`, and a page with no answer gives `timeout`.
 * - A new capture in a full pool stops the oldest capture.
 * - The capture of `main.ts` loads pages that ask for a server of this computer. They use a redirect, a part of the page
 *   and a second DNS answer. No request reaches that server. With the policy off, each one does, so the pages are real.
 *
 * After the checks, no window of a capture stays open. `tsdown -c tsdown.e2e.config.ts` builds this file, and CI starts it with
 * `pnpm --filter @pairrank/desktop e2e`.
 */
import { errorMessage } from "@mark1russell7/text";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPLACED, type StoppableCapture, capturePool, publicCapture } from "@pairrank/host/pictures";
import { POLICY_OFF, captureTrap } from "@pairrank/host/testing";
import { type CaptureResult, PICTURE_SIZE } from "@pairrank/surfaces";
import { BrowserWindow, app, nativeImage, session } from "electron";
import { electronCapture } from "../capture.ts";
import { policyCapture } from "../capture-session.ts";
import { PAINT_DELAY_MS, PICTURE_QUALITY, SITE_PARTITION } from "../index.ts";

/** The color of the page of the check, as red, green and blue. */
const COLOR = [0x33, 0x66, 0xcc] as const;
/** The largest difference of one channel of the picture from the color. JPEG changes the color a little. */
const TOLERANCE = 24;

const folder = mkdtempSync(join(tmpdir(), "pairrank-capture-"));
app.setPath("userData", folder);
// The Linux runner of CI has a virtual display and no GPU. There, a window off the screen paints no frame in the GPU
// mode, so the check uses the software mode on Linux. On Windows the check passes in the GPU mode (2026-11-08).
if (process.platform === "linux") app.disableHardwareAcceleration();
// The check closes each window of a capture, and the app must not stop then
app.on("window-all-closed", () => undefined);

const started = Date.now();
const say = (text: string): void => console.log(`${String(Date.now() - started).padStart(6)} ms  ${text}`);

/** This function throws when a condition is false. */
function check(condition: boolean, what: string): void {
  if (!condition) throw new Error(what);
  say(`passed: ${what}`);
}

const sites = createServer((request, response) => {
  if (request.url === "/hang") return; // This page never answers
  if (request.url === "/old") {
    response.writeHead(302, { location: "/" });
    response.end();
    return;
  }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>Capture</title><body style="margin:0;height:100vh;background:rgb(${COLOR.join(",")})"></body>`);
});

/** This function gives a port of the loopback address that nothing listens on. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  // test-ports: the check needs a port that nothing listens on
  await new Promise((done) => server.close(done));
  return port;
}

/** This function gives the color at the center of a picture, as red, green and blue. */
function centerOf(picture: string): { width: number; rgb: [number, number, number] } {
  const image = nativeImage.createFromDataURL(picture);
  const { width, height } = image.getSize();
  const bitmap = image.toBitmap();
  const at = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
  // The bitmap of Electron has the order blue, green, red and alpha
  return { width, rgb: [bitmap[at + 2] ?? 0, bitmap[at + 1] ?? 0, bitmap[at] ?? 0] };
}

const describe = (result: CaptureResult): string => (result.ok ? `a picture of ${result.picture.length} characters` : `${result.reason}: ${result.detail ?? ""}`);

/** The time limit of the whole check. A hang then fails the check, and CI does not wait for the limit of the job. */
const CHECK_LIMIT_MS = 180_000;

/** This function tells if a picture has the color at its center. */
const hasColor = (rgb: readonly number[]): boolean => rgb.every((channel, index) => Math.abs(channel - (COLOR[index] ?? 0)) <= TOLERANCE);

/**
 * This function examines the policy of the captures of `main.ts`. The public page gives its picture, with the cookie of
 * the site view. The local server gets no connection from the other pages. A refused page gives a clear refusal, and a
 * page with a refused part gives its picture.
 */
async function policyChecks(): Promise<void> {
  const trap = await captureTrap(`rgb(${COLOR.join(",")})`);
  try {
    const sites = session.fromPartition(SITE_PARTITION);
    await sites.cookies.set({ url: trap.safe, name: "login", value: "1" });
    const run = policyCapture(electronCapture({ timeoutMs: 15_000, paintDelayMs: PAINT_DELAY_MS, quality: PICTURE_QUALITY }), () => sites, say);
    const take = (url: string, allow: readonly string[]) => publicCapture(run, { resolve: trap.resolver(), allow })(url, PICTURE_SIZE, new AbortController().signal);

    const shown = await take(trap.safe, trap.allow);
    say(`the public page through the policy: ${describe(shown)}`);
    check(shown.ok && hasColor(centerOf(shown.picture).rgb), "the capture through the policy gives the picture of a public page");
    check(trap.cookies() === "login=1", "the capture has the cookie of the site view");

    for (const { name, url, part } of trap.cases) {
      const before = trap.reached();
      const result = await take(url, trap.allow);
      const reached = trap.reached() - before;
      say(`${name}: ${reached} connections to the local server, and ${describe(result)}`);
      check(reached === 0, `${name} does not reach the local server`);
      if (part) check(result.ok && hasColor(centerOf(result.picture).rgb), `${name} leaves the picture of the page`);
      else check(!result.ok && (result.detail ?? "").includes("which is not public"), `${name} gives a clear refusal`);
      await take(url, POLICY_OFF);
      check(trap.reached() > before, `${name} reaches the local server with the policy off, so the case is real`);
    }
  } finally {
    await trap.close();
  }
}

/** This function does each check. It gives the exit code of the check. */
async function checks(): Promise<number> {
  await new Promise<void>((done) => sites.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(sites.address() as AddressInfo).port}`;
  // These checks examine the window only, so its session has no proxy and it loads the local sites
  const windowOf = (timeoutMs: number): StoppableCapture => {
    const run = electronCapture({ timeoutMs, paintDelayMs: PAINT_DELAY_MS, quality: PICTURE_QUALITY });
    return (url, size, signal) => run(url, size, signal, "capture-check");
  };
  const capture = windowOf(15_000);
  const never = new AbortController().signal;

  const shown = await capture(`${origin}/old`, PICTURE_SIZE, never);
  say(`the page: ${describe(shown)}`);
  check(shown.ok, "the capture of a page gives a picture");
  if (shown.ok) {
    check(shown.picture.startsWith("data:image/jpeg;base64,"), "the picture is a JPEG image");
    check(shown.title === "Capture" && shown.url === `${origin}/`, "the result has the title, and the address after the redirect");
    const { width, rgb } = centerOf(shown.picture);
    say(`the picture is ${width} px wide, and its center is rgb(${rgb.join(", ")})`);
    check(width > 0 && width <= PICTURE_SIZE.w, "the picture is at most as wide as the window");
    check(hasColor(rgb), "the picture has the color of the page");
  }

  const refused = await capture(`http://127.0.0.1:${await closedPort()}/`, PICTURE_SIZE, never);
  say(`a closed port: ${describe(refused)}`);
  check(!refused.ok && refused.reason === "refused", "a closed port gives the reason refused");

  const slow = await windowOf(1500)(`${origin}/hang`, PICTURE_SIZE, never);
  say(`no answer: ${describe(slow)}`);
  check(!slow.ok && slow.reason === "timeout", "a page with no answer gives the reason timeout");

  const pool = capturePool(capture, 1);
  const [first, second] = await Promise.all([pool.capture(`${origin}/hang`, PICTURE_SIZE), pool.capture(`${origin}/`, PICTURE_SIZE)]);
  say(`the pool: ${describe(first)}, then ${describe(second)}`);
  check(!first.ok && first.detail === REPLACED && second.ok, "a new capture in a full pool stops the oldest capture");

  await policyChecks();

  check(BrowserWindow.getAllWindows().length === 0, "no window of a capture stays open");
  say("The capture check passed.");
  return 0;
}

/** This function closes the server and the folder of the check, and stops Electron with the code. */
function finish(code: number): void {
  sites.closeAllConnections();
  sites.close();
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // Windows keeps the folder locked while Electron operates. The folder is in the temporary folder of the system.
  }
  app.exit(code);
}

setTimeout(() => {
  console.error(`The capture check failed: it did not end in ${CHECK_LIMIT_MS} ms.`);
  finish(1);
}, CHECK_LIMIT_MS);
say("The capture check starts.");
// Electron fires ready after the main module ends. Thus the module does not wait for ready at its top level.
void app
  .whenReady()
  .then(checks)
  .catch((error: unknown) => {
    console.error(`The capture check failed: ${errorMessage(error)}`);
    return 1;
  })
  .then(finish);
