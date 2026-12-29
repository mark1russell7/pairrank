/**
 * The rules of the desktop app @pairrank/desktop, as data and pure functions. The main process (`main.ts`) applies them.
 * Thus a test examines each rule with no Electron process.
 *
 * The safety rules come from `@mark1russell7/desktop`, for example the options of the windows and the views, the content
 * security policy and the navigation. This file has only the rules of pairrank.
 *
 * @packageDocumentation
 */
import { type DownloadSession, type PermissionSession, type WindowOptions, allowsSiteNavigation, refuseDownloads, refusePermissions } from "@mark1russell7/desktop";
import { type Rect, type SizedRect, scaleRect, snapRect, toSizedRect } from "@mark1russell7/layout-contract";
import { type LockState, lockStops } from "@pairrank/surfaces";

export * from "./constants.ts";
export * from "./data.ts";
export * from "./installer.ts";

/** The session of the views of the sites. It keeps the logins of the sites, and it is not the session of the page. */
export const SITE_PARTITION = "persist:sites";

/** The size and the title of the window of the app. `windowOptions` of `@mark1russell7/desktop` gives the safe options. */
export const APP_WINDOW: WindowOptions = { width: 1400, height: 900, minWidth: 720, minHeight: 480, title: "pairrank" };

/** This function makes a session refuse each permission and each download: the camera, the microphone, the notifications and the others. */
export function restrictSession(session: PermissionSession & DownloadSession): void {
  refusePermissions(session);
  refuseDownloads(session);
}

/** The time from the end of the load of a capture to its picture, in milliseconds. The page paints in this time. */
export const PAINT_DELAY_MS = 600;

/** The quality of the JPEG picture of a capture, from 0 to 100. */
export const PICTURE_QUALITY = 80;

/** The frames each second of the window of a capture. The capture needs only the last frame. */
export const CAPTURE_FRAME_RATE = 10;

/** The most tabs of one slot. A site that opens more windows gets a `blocked` event, so a flood of windows stops. */
export const MAX_TABS = 8;

/**
 * The decision for a navigation of a site in its view: `allow` it, `refuse` it (not a web address), or `block` it (the
 * lock stops it).
 */
export type NavigationDecision = "allow" | "refuse" | "block";

/** The inputs that end the first load of a tab at once, so its lock holds. Each is a press of a key, a mouse button, a finger or a pen. */
const ARMING_INPUTS: ReadonlySet<string> = new Set(["mouseDown", "rawKeyDown", "keyDown", "touchStart", "gestureTapDown", "pointerDown"]);

/** This function tells if an input event of a view is a press, which arms the lock of its tab. A move or a scroll does not. */
export function armsLock(type: string): boolean {
  return ARMING_INPUTS.has(type);
}

/**
 * This function decides a navigation that a site starts in its view: a click, a script or a form. The state of the lock
 * of the tab decides for each web address (`SITE_LOCK` of `@pairrank/surfaces`).
 */
export function navigationOf(target: string, lock: LockState): NavigationDecision {
  if (!allowsSiteNavigation(target)) return "refuse";
  return lockStops(lock, "navigate") ? "block" : "allow";
}

/**
 * This function gives the tab to show after a close, from the tabs in their order. The close of a tab that the slot does
 * not show keeps the open tab. The close of the open tab shows the tab before it. The first tab (the site) stays.
 */
export function tabAfterClose(tabs: readonly number[], active: number, closed: number): number {
  const index = tabs.indexOf(closed);
  if (index <= 0 || closed !== active) return active;
  return tabs[index - 1] ?? active;
}

/**
 * This function gives the bounds of a view from the box of its slot. The page sends the box in CSS pixels, and a view
 * is in the pixels of the window. Thus the box gets the zoom factor of the page first. Then each edge goes to a whole
 * pixel, so two boxes that touch still touch.
 */
export function viewBounds(box: Rect, zoom: number): SizedRect {
  return toSizedRect(snapRect(scaleRect(box, zoom)));
}
