/**
 * The trap of the capture tests. It starts two servers on this computer. The site stands for a public site, and the
 * trap stands for a computer of the local network. Each case is a page of the site that asks for the trap. The trap
 * counts each connection, so a test of a host fails when one capture reaches it.
 */
import { type Server, createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import type { HostResolver } from "@procedures/http";

/** One page that asks for the trap. */
export interface TrapCase {
  readonly name: string;
  readonly url: string;
  /** True when only a part of the page asks for the trap. A capture that knows the address of its page then gives a picture. */
  readonly part: boolean;
}

/** The servers of the capture tests. */
export interface CaptureTrap {
  /** The entry of `allow` of `publicCapture` that makes the site public. It names no address of the trap. */
  readonly allow: readonly string[];
  /** The page that asks for no other host. It has one color. */
  readonly safe: string;
  readonly cases: readonly TrapCase[];
  /**
   * This function gives a resolver for one capture. The first answer is public: `publicCapture` reads it before the
   * load. Each later answer is this computer.
   */
  resolver(): HostResolver;
  /** This function gives the cookies of the last request for the page `safe`, as the header `Cookie` has them. */
  cookies(): string;
  /** This function gives the count of the connections to the trap. */
  reached(): number;
  close(): Promise<void>;
}

/** The entries of `allow` that switch the policy off. With them, each case reaches the trap. */
export const POLICY_OFF: readonly string[] = ["0.0.0.0/0", "::/0"];

const LOOPBACK = "127.0.0.1";
const PUBLIC = "93.184.215.14";
const SITE = "site.example";
const REBIND = "rebind.example";

/** This function starts a server on a free port of the loopback address, and gives the port. */
async function listen(server: Server): Promise<number> {
  await new Promise<void>((done) => server.listen(0, LOOPBACK, done));
  return (server.address() as AddressInfo).port;
}

/** This function closes a server and its connections. */
function close(server: Server): Promise<void> {
  return new Promise((done) => {
    server.close(() => done());
    server.closeAllConnections();
  });
}

/** This function starts the site and the trap. The page `safe` has the color `color`, as a CSS color. */
export async function captureTrap(color = "rgb(0, 128, 255)"): Promise<CaptureTrap> {
  let connections = 0;
  const trap = createServer((_request, response) => response.end("trap"));
  trap.on("connection", () => (connections += 1));
  const trapPort = await listen(trap);

  const page = (part: string): string => `<!doctype html><title>Site</title><body style="margin:0;height:100vh;background:${color}">${part}</body>`;
  const pages: Readonly<Record<string, string>> = {
    "/": page(""),
    "/address": page(`<img src="http://${LOOPBACK}:${trapPort}/part.png">`),
    "/name": page(`<img src="http://${REBIND}:${trapPort}/part.png">`),
  };
  let cookies = "";
  const site = createServer((incoming, response) => {
    const path = incoming.url ?? "/";
    if (path === "/") cookies = incoming.headers.cookie ?? "";
    const body = pages[path];
    if (path === "/redirect") response.writeHead(302, { location: `http://${LOOPBACK}:${trapPort}/` }).end();
    else if (body === undefined) response.writeHead(404).end();
    else response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(body);
  });
  const origin = `http://${SITE}:${await listen(site)}`;

  return {
    allow: [new URL(origin).host],
    safe: `${origin}/`,
    cases: [
      { name: "a redirect", url: `${origin}/redirect`, part: false },
      { name: "a part of the page", url: `${origin}/address`, part: true },
      { name: "a part of the page with a second DNS answer", url: `${origin}/name`, part: true },
      { name: "a page with a second DNS answer", url: `http://${REBIND}:${trapPort}/`, part: false },
    ],
    resolver: () => {
      let first = true;
      return async (hostname) => {
        // A browser also asks for hosts of its own, for example for its updates
        if (hostname !== SITE && hostname !== REBIND) throw Object.assign(new Error(`ENOTFOUND ${hostname}`), { code: "ENOTFOUND" });
        const address = first ? PUBLIC : LOOPBACK;
        first = false;
        return [{ address, family: 4 }];
      };
    },
    cookies: () => cookies,
    reached: () => connections,
    close: async () => {
      await Promise.all([close(site), close(trap)]);
    },
  };
}

/** The end of a load of `loadThrough`: the address, the status and the text of the last page. */
export interface LoadedPage {
  readonly url: string;
  readonly status: number;
  readonly body: string;
}

/** This function sends one GET request through a proxy. */
function get(proxy: string, url: string): Promise<LoadedPage & { readonly location: string | undefined }> {
  const { hostname, port } = new URL(proxy);
  return new Promise((resolve, reject) => {
    const outgoing = request({ host: hostname, port, path: url, headers: { host: new URL(url).host }, agent: false }, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (text: string) => (body += text));
      response.on("end", () => resolve({ url, status: response.statusCode ?? 0, body, location: response.headers.location }));
      response.on("error", reject);
    });
    outgoing.on("error", reject);
    outgoing.end();
  });
}

/**
 * This function loads a page as a browser does: it sends the page, each redirect and each picture of the page through
 * the proxy. A unit test uses it in place of a browser.
 */
export async function loadThrough(proxy: string, url: string): Promise<LoadedPage> {
  let page = await get(proxy, url);
  for (let hops = 0; page.location !== undefined && hops < 5; hops += 1) page = await get(proxy, new URL(page.location, url).href);
  for (const [, source] of page.body.matchAll(/<img src="([^"]+)"/g)) if (source !== undefined) await get(proxy, source);
  return { url: page.url, status: page.status, body: page.body };
}
