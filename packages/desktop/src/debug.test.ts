import { spawn } from "node:child_process";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import { expect, it } from "vitest";
import { debugPortIn, targetsOf, until } from "./e2e/debug.ts";

it("the port of a debug server comes from its line, also when the line comes in two parts", async () => {
  const output = new PassThrough();
  const pages = debugPortIn(output, "DevTools");
  const main = debugPortIn(output, "Debugger");
  output.write("Debugger listening on ws://127.0.0.1:40001/3f\n[1:2] a warning\nDevTools listening on ws://127.0.0.1:400");
  await new Promise((done) => setImmediate(done));
  expect([pages(), main()]).toEqual([undefined, 40_001]);
  output.write("02/devtools/browser/5a\n");
  await new Promise((done) => setImmediate(done));
  expect([pages(), main()]).toEqual([40_002, 40_001]);
});

it("a process with the inspector on port 0 gives its real port, and the port has its target", async () => {
  const child = spawn(process.execPath, ["--inspect=0", "-e", "setInterval(() => undefined, 1000)"], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const port = debugPortIn(child.stderr, "Debugger");
    const target = await until("target of the inspector", async () => (await targetsOf(port()))[0]);
    expect(port()).toBeGreaterThan(0);
    expect(target.webSocketDebuggerUrl).toContain(`127.0.0.1:${String(port())}/`);
  } finally {
    const ended = once(child, "exit");
    child.kill();
    await ended;
  }
});

it("a debug port that is not known has no targets", async () => {
  expect(await targetsOf(undefined)).toEqual([]);
});
