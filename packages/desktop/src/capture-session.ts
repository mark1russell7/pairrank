/**
 * The sessions of the captures in the main process. Each request of a capture goes through the policy proxy of
 * `@procedures/http`, so the guard of `publicCapture` examines the address that the connection uses.
 *
 * - A session has one proxy for all its windows. Thus a capture does not use the session of the site views: a person
 *   can open a site of the local network in a view.
 * - Each capture that operates has a session of its own, in memory. The next capture uses the session again, because
 *   Electron keeps each session until the app stops.
 * - The proxy and the data of the session go away at the end of the capture.
 */
import type { CaptureResult, PictureSize } from "@pairrank/surfaces";
import type { GuardedCapture } from "@pairrank/host/pictures";
import { type PolicyProxy, startPolicyProxy } from "@procedures/http";
import { type Session, session } from "electron";
import { restrictSession } from "./index.ts";

/**
 * A capture in a window of the session `partition`. A pool does not accept it: only `policyCapture` gives a session
 * whose requests go through the policy.
 */
export type WindowCapture = (url: string, size: PictureSize, signal: AbortSignal, partition: string) => Promise<CaptureResult>;

/** One session of the captures and the name of its partition. */
interface CaptureSession {
  readonly partition: string;
  readonly session: Session;
}

/**
 * This function sends each request of a session through the proxy. The rule `<-loopback>` includes the loopback
 * addresses, which Chromium keeps from a proxy without it. The function throws when the session does not use the proxy.
 */
async function route(target: Session, proxy: PolicyProxy): Promise<void> {
  await target.setProxy({ mode: "fixed_servers", proxyRules: proxy.url, proxyBypassRules: "<-loopback>" });
  // An open connection of an earlier capture does not use the new proxy
  await target.closeAllConnections();
  for (const url of ["https://a.example/", "http://127.0.0.1/", "ws://localhost/"]) {
    const used = await target.resolveProxy(url);
    if (used.trim() !== `PROXY ${proxy.host}:${proxy.port}`) throw new Error(`The window of the capture does not use the policy proxy (${used}), so the app takes no picture.`);
  }
}

/** This function copies the cookies that `from` sends to the site. Thus the picture shows the site as its view does, also after a login. */
async function copyCookies(from: Session, to: Session, url: string): Promise<void> {
  const cookies = await from.cookies.get({ url });
  const copies = cookies.map(({ name, value, domain, hostOnly, path, secure, httpOnly, sameSite, expirationDate }) =>
    to.cookies.set({
      url,
      name,
      value,
      sameSite,
      ...(domain === undefined || hostOnly === true ? {} : { domain }),
      ...(path === undefined ? {} : { path }),
      ...(secure === undefined ? {} : { secure }),
      ...(httpOnly === undefined ? {} : { httpOnly }),
      ...(expirationDate === undefined ? {} : { expirationDate }),
    }),
  );
  // A cookie that the new session refuses is not necessary for a picture
  await Promise.allSettled(copies);
}

/** This function removes the cookies, the storage and the cache of a session. */
async function clear(target: Session): Promise<void> {
  await target.closeAllConnections();
  await target.clearData();
}

/**
 * This function gives a capture whose requests all go through the guard of `publicCapture`. The proxy operates only
 * during the capture. The function `sites` gives the session of the site views, which has the cookies of the sites.
 */
export function policyCapture(run: WindowCapture, sites: () => Session): GuardedCapture {
  const free: CaptureSession[] = [];
  let count = 0;
  const take = (): CaptureSession => {
    const kept = free.pop();
    if (kept !== undefined) return kept;
    count += 1;
    // With no prefix "persist:", the session stays in memory
    const partition = `captures-${count}`;
    const made = session.fromPartition(partition, { cache: false });
    restrictSession(made);
    return { partition, session: made };
  };
  return async (url, size, signal, { hostPolicy, onHostRefusal }) => {
    const own = take();
    try {
      const proxy = await startPolicyProxy({ policy: hostPolicy, onRefusal: onHostRefusal });
      try {
        await route(own.session, proxy);
        await copyCookies(sites(), own.session, url);
        return await run(url, size, signal, own.partition);
      } finally {
        await proxy.close();
      }
    } finally {
      // The result does not wait for the clean session. A session that does not get clean is not used again
      void clear(own.session).then(
        () => free.push(own),
        () => undefined,
      );
    }
  };
}
