/**
 * The still pictures of the sites, as a procedure. A host captures a site: the desktop app in a window off the screen,
 * the browser host in a headless browser. The page shows the picture when the site cannot show. Both hosts use this
 * module, and it has no code of a host.
 */
import { PreemptedError, preemptivePool } from "@mark1russell7/service/channel";
import { errorMessage } from "@mark1russell7/text";
import { type Capture, type CaptureResult, MAX_URL, type PictureSize } from "@pairrank/surfaces";
import { isWebUrl } from "@pairrank/input";
import { type ProcedureModule, createProcedure, defineModule, typed } from "@procedures/client";
import { type HostPolicy, type HostResolver, type ProxyRefusal, createHostPolicy, isLocalName, isPublicAddress, parseAddress, specialClass } from "@procedures/http";
import { z } from "zod";

/** A capture that a signal stops. When the signal stops it, the capture closes its window, and ends soon. */
export type StoppableCapture = (url: string, size: PictureSize, signal: AbortSignal) => Promise<CaptureResult>;

/** The rule for the requests of one capture. A host gives it to the program that loads the site. */
export interface CaptureGuard {
  /** The policy of each request: the page, each redirect and each part of the page. It pins the address that it examined. */
  readonly hostPolicy: HostPolicy;
  /** This function gets each request that the policy refused. The request got no connection. */
  readonly onHostRefusal: (refusal: ProxyRefusal) => void;
}

/**
 * A capture that sends each request through its guard. A pool does not accept it: only `publicCapture` gives a guard.
 * Thus the types stop a host that captures with no policy.
 */
export type GuardedCapture = (url: string, size: PictureSize, signal: AbortSignal, guard: CaptureGuard) => Promise<CaptureResult>;

/** The captures of a host. */
export interface CapturePool {
  /** This function captures a site. When `max` captures operate, it stops the oldest capture first. */
  readonly capture: Capture;
  /** This function stops each capture that operates. */
  stop(): void;
}

/** The most captures that operate at the same time in a host. A new capture stops the oldest capture. */
export const MAX_CAPTURES = 2;

/** The detail of a capture that a newer capture stopped. */
export const REPLACED = "A newer capture replaced this capture.";

/** The detail of a capture that the host stopped. */
export const STOPPED = "The host stopped the capture.";

/**
 * This function gives captures that operate `max` at a time. A new capture stops the oldest capture, because the page
 * ignores the picture of an earlier load. Thus a fast change of sites does not start many windows or browsers. The pool is
 * `preemptivePool` of `@mark1russell7/service`. This function only changes each stop and each error to a failure.
 *
 * A stopped capture ends at once with a failure. A capture that throws ends with the reason `network`.
 */
export function capturePool(run: StoppableCapture, max: number): CapturePool {
  // preemptivePool throws a RangeError when max is not an integer of 1 or more
  const pool = preemptivePool(max);
  const failure = (error: unknown): CaptureResult => {
    // The pool stops the oldest capture with its own error. The page gets the text of this app.
    return { ok: false, reason: "network", detail: error instanceof PreemptedError ? REPLACED : errorMessage(error) };
  };
  return {
    capture: (url, size) => pool.run((signal) => run(url, size, signal)).catch(failure),
    stop: () => pool.stop(new Error(STOPPED)),
  };
}

/** The smallest and the largest side of the window of a capture, in CSS pixels. */
export const CAPTURE_SIDES = { min: 64, max: 4096 } as const;

/**
 * This function gives the reason that a still picture refuses the host of an address, or `undefined` for a public host.
 * It refuses a name of this computer or of the local network (`isLocalName` of `@procedures/http`). It also refuses an
 * IP address that is not public, also in an IPv6 form. Examples are loopback, private and link-local addresses and
 * `0.0.0.0`. `isPublicAddress` of `@procedures/http` has all the ranges.
 *
 * The function reads no DNS. `publicCapture` examines the addresses of a name.
 *
 * @param allow - The hosts that pass all the same, as `URL` writes them: `127.0.0.1` or `[::1]`. Only a test of local sites gives them.
 */
export function hostRefusal(address: string, allow: readonly string[] = []): string | undefined {
  let hostname: string;
  try {
    // The URL parser writes each form of an IPv4 address in dotted decimal: 2130706433 and 0x7f.1 are 127.0.0.1
    hostname = new URL(address).hostname;
  } catch {
    return "The address of a capture is not a valid address.";
  }
  if (allow.includes(hostname)) return undefined;
  const ip = parseAddress(hostname);
  if (ip !== undefined) {
    return isPublicAddress(ip) ? undefined : `A still picture shows only a public site. The address ${hostname} is not public (${specialClass(ip) ?? "special"}).`;
  }
  return isLocalName(hostname) ? `A still picture shows only a public site. The host ${hostname} is a name of this computer or of the local network.` : undefined;
}

/** The options of `publicCapture`. */
export interface PublicCaptureOptions {
  /**
   * The addresses of a host name. `systemResolver` of `@procedures/http` is one, and the session of Electron gives
   * another (`resolveHost`).
   */
  readonly resolve: HostResolver;
  /** The entries of `allow` of `createHostPolicy`. The default is none. Only a check with local sites gives them. */
  readonly allow?: readonly string[] | undefined;
}

/**
 * This function gives a capture that shows only a public site. It is the one place of the policy, for each host.
 *
 * - First it finds the addresses of the host name with `resolve`. When an address is on this computer or on the local
 *   network, the capture gives a failure and opens no window. A lookup that fails does not stop the capture.
 * - Then `run` gets a guard for each request of the browser. The guard examines the address that the connection uses.
 *   Thus a redirect, a part of the page and a later DNS answer cannot reach a local address.
 * - A capture that gives the last address of its page fails when the policy refused the host of that address. A refused
 *   part of the page only leaves a hole in the picture. Many pages have a part that a hosts file sends to `127.0.0.1`.
 * - A capture that gives no address fails at each refused host, because nobody can tell a page from a part. The names
 *   that a DNS filter blocks with `0.0.0.0` do not count.
 * - The failure names the host.
 */
export function publicCapture(run: GuardedCapture, { resolve, allow }: PublicCaptureOptions): StoppableCapture {
  return async (url, size, signal) => {
    const failure = (detail: string): CaptureResult => ({ ok: false, reason: "network", detail });
    const first = hostRefusal(url) ?? (await nameRefusal(new URL(url).hostname, resolve));
    if (first !== undefined) return failure(first);
    const filtered = new Set<string>();
    const refused = new Set<string>();
    const refusal = (hostname: string): CaptureResult =>
      failure(`A still picture shows only a public site. The page asked for the host ${hostname}, which is not public.`);
    /** This function gives the first refused host that no DNS filter blocks. */
    const firstRefused = (): string | undefined => [...refused].find((each) => !filtered.has(each));
    const guard: CaptureGuard = {
      hostPolicy: createHostPolicy({
        ...(allow === undefined ? {} : { allow }),
        resolve: async (hostname) => {
          const found = await resolve(hostname);
          if (found.length > 0 && found.every((each) => isNoAddress(each.address))) filtered.add(hostname);
          else filtered.delete(hostname);
          return found;
        },
      }),
      onHostRefusal: (each) => void refused.add(refusedHost(each)),
    };
    let result: CaptureResult;
    try {
      result = await run(url, size, signal, guard);
    } catch (error) {
      const host = firstRefused();
      if (host === undefined) throw error;
      return refusal(host);
    }
    if (result.ok && result.url !== undefined) {
      const { hostname } = new URL(result.url);
      return refused.has(hostname) ? refusal(hostname) : result;
    }
    // A time limit or a crash has its own reason
    const host = result.ok || result.reason === "network" ? firstRefused() : undefined;
    return host === undefined ? result : refusal(host);
  };
}

/** This function tells if an address is `0.0.0.0` or `::`, the answer of a DNS filter for a blocked name. */
function isNoAddress(address: string): boolean {
  return parseAddress(address)?.every((byte) => byte === 0) ?? false;
}

/** This function gives the host name of a refused request. The target of `CONNECT` is `host:port`, and another target is a URL. */
function refusedHost({ method, target }: ProxyRefusal): string {
  return new URL(method === "CONNECT" ? `http://${target}` : target).hostname;
}

/** This function gives the reason to refuse a host name with an address that is not public, or `undefined`. */
async function nameRefusal(hostname: string, resolve: HostResolver): Promise<string | undefined> {
  // An IP address has no name to find
  if (parseAddress(hostname) !== undefined) return undefined;
  let found: readonly { readonly address: string }[];
  try {
    found = await resolve(hostname);
  } catch {
    return undefined;
  }
  const local = found.find((each) => !isPublicAddress(each.address));
  return local === undefined ? undefined : `A still picture shows only a public site. The host ${hostname} has the address ${local.address}, which is not public.`;
}

const URL_ERROR = "The address of a capture is an http or https address.";
const SIDE_ERROR = `The width and the height of a capture are integers from ${CAPTURE_SIDES.min} to ${CAPTURE_SIDES.max}.`;
const SideSchema = z.int({ error: SIDE_ERROR }).min(CAPTURE_SIDES.min, { error: SIDE_ERROR }).max(CAPTURE_SIDES.max, { error: SIDE_ERROR });

/** This function gives the schema of the input of `pictures.capture`. The hosts of `allow` pass the rule of `hostRefusal`. */
function captureInput(allow: readonly string[]) {
  return z.strictObject({
    url: z
      .string({ error: URL_ERROR })
      .max(MAX_URL, { error: `The address of a capture is a text of ${MAX_URL} characters or fewer.` })
      .refine(isWebUrl, { error: URL_ERROR, abort: true })
      .superRefine((url, context) => {
        const refusal = hostRefusal(url, allow);
        if (refusal !== undefined) context.addIssue({ code: "custom", message: refusal });
      }),
    // A size that is not an object gets the message of the sides. An extra key keeps its own message.
    size: z.strictObject({ w: SideSchema, h: SideSchema }, { error: (issue) => (issue.code === "invalid_type" ? SIDE_ERROR : undefined) }),
  });
}

/** The options of `picturesModule`. */
export interface PicturesOptions {
  /**
   * The hosts on this computer or on the local network that a capture can show all the same, as `URL` writes them: for
   * example `127.0.0.1`. The default is none. Only a check of local sites gives them.
   */
  readonly allow?: readonly string[] | undefined;
}

/**
 * This function gives the module of the procedure `pictures.capture`. The procedure loads a site out of the view of
 * the user, and gives a picture of it. A capture does not throw: a failure is a result with a reason.
 */
export function picturesModule(capture: Capture, options: PicturesOptions = {}): ProcedureModule {
  return defineModule("@pairrank/host/pictures", [
    createProcedure()
      .path(["pictures", "capture"])
      .input(captureInput(options.allow ?? []))
      .output(typed<CaptureResult>())
      .meta({
        description: "Load a site out of the view of the user, and give a still picture of it",
        // Each capture has a session of its own, so the site changes no cookie of its view
        effects: { reads: ["network"], writes: [], idempotent: false, destructive: false },
      })
      .handler(({ url, size }) => capture(url, size))
      .build(),
  ]);
}
