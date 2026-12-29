/**
 * A fake of the module `electron` for a run of the built main process in Node.js, with no Electron. It keeps the options
 * and the handlers that the main process gives to Electron, and `built-rules.ts` reads them.
 */
import { EventEmitter } from "node:events";

/** The decision of a listener on an event that it can stop. */
export type Decision = "allow" | "refuse";

/** This function sends an event that a listener can stop, and gives the decision. */
export function decide(target: EventEmitter, event: string, ...rest: unknown[]): Decision {
  let decision: Decision = "allow";
  target.emit(event, { preventDefault: () => (decision = "refuse") }, ...rest);
  return decision;
}

/** A fake of a session. It keeps the two handlers of the permissions. */
export class FakeSession extends EventEmitter {
  request: ((contents: unknown, permission: string, answer: (granted: boolean) => void) => void) | undefined;
  check: (() => boolean) | undefined;
  setPermissionRequestHandler(handler: FakeSession["request"]): void {
    this.request = handler;
  }
  setPermissionCheckHandler(handler: FakeSession["check"]): void {
    this.check = handler;
  }
}

const sessions = new Map<string, FakeSession>();
export const session: { readonly defaultSession: FakeSession; fromPartition(partition: string): FakeSession } = {
  defaultSession: new FakeSession(),
  fromPartition(partition: string): FakeSession {
    const found = sessions.get(partition) ?? new FakeSession();
    sessions.set(partition, found);
    return found;
  },
};

/** The options of a fake window or a fake view. */
export interface FakeOptions {
  readonly webPreferences?: { readonly partition?: string };
}

/** A fake of a `webContents`. It keeps the handler of the new windows and each message to the page. */
export class FakeContents extends EventEmitter {
  readonly session: FakeSession;
  readonly posted: { readonly channel: string; readonly ports: readonly FakePort[] }[] = [];
  openWindow: ((details: { url: string; disposition: string }) => { action: string }) | undefined;
  readonly navigationHistory = { canGoBack: (): boolean => false, canGoForward: (): boolean => false, clear: (): void => undefined };
  constructor(options: FakeOptions) {
    super();
    const partition = options.webPreferences?.partition ?? "";
    this.session = partition === "" ? session.defaultSession : session.fromPartition(partition);
    // Electron tells the app each new `webContents` before its owner uses it
    app.emit("web-contents-created", {}, this);
  }
  setWindowOpenHandler(handler: FakeContents["openWindow"]): void {
    this.openWindow = handler;
  }
  postMessage(channel: string, _message: unknown, ports: readonly FakePort[]): void {
    this.posted.push({ channel, ports });
  }
  loadURL(): Promise<void> {
    return Promise.resolve();
  }
  focus(): void {}
  close(): void {}
  getZoomFactor(): number {
    return 1;
  }
  getURL(): string {
    return "";
  }
  getTitle(): string {
    return "";
  }
  isLoading(): boolean {
    return false;
  }
  isDestroyed(): boolean {
    return false;
  }
  isWaitingForResponse(): boolean {
    return false;
  }
}

/** The windows and the views that the main process made, in order. */
export const windows: BrowserWindow[] = [];
export const views: WebContentsView[] = [];

/** A fake of a window. Its load ends at once, so the main process makes the ports and the views of the page. */
export class BrowserWindow extends EventEmitter {
  readonly webContents: FakeContents;
  readonly contentView = { addChildView: (): void => undefined, removeChildView: (): void => undefined };
  readonly options: FakeOptions;
  constructor(options: FakeOptions) {
    super();
    this.options = options;
    this.webContents = new FakeContents(options);
    windows.push(this);
  }
  static getAllWindows(): BrowserWindow[] {
    return windows;
  }
  loadURL(url: string): Promise<void> {
    loaded.push(url);
    this.webContents.emit("did-finish-load");
    return Promise.resolve();
  }
  isDestroyed(): boolean {
    return false;
  }
  isVisible(): boolean {
    return true;
  }
  show(): void {}
}

/** Each address that a window loaded. */
export const loaded: string[] = [];

/** A fake of a view of a site. */
export class WebContentsView {
  readonly webContents: FakeContents;
  readonly options: FakeOptions;
  constructor(options: FakeOptions) {
    this.options = options;
    this.webContents = new FakeContents(options);
    views.push(this);
  }
  setVisible(): void {}
  setBounds(): void {}
}

/** One end of a fake message channel. A message comes at the other end at once. */
export class FakePort extends EventEmitter {
  other: FakePort | undefined;
  postMessage(data: unknown): void {
    this.other?.emit("message", { data, ports: [] });
  }
  start(): void {}
  close(): void {}
}

export class MessageChannelMain {
  readonly port1: FakePort = new FakePort();
  readonly port2: FakePort = new FakePort();
  constructor() {
    this.port1.other = this.port2;
    this.port2.other = this.port1;
  }
}

/** The schemes and the handlers of the requests of the page. */
export const schemes: unknown[] = [];
export const handlers: Map<string, (request: Request) => Promise<Response>> = new Map();
export const protocol: {
  registerSchemesAsPrivileged(each: readonly unknown[]): void;
  handle(scheme: string, handler: (request: Request) => Promise<Response>): void;
} = {
  registerSchemesAsPrivileged: (each: readonly unknown[]): void => void schemes.push(...each),
  handle: (scheme: string, handler: (request: Request) => Promise<Response>): void => void handlers.set(scheme, handler),
};

/** Each stop of the app with its exit code. */
export const exits: number[] = [];
/** A fake of the app. `FAKE_APP_DATA` gives the folder of its data. */
class FakeApp extends EventEmitter {
  readonly isPackaged = false;
  getPath(): string {
    const folder = process.env["FAKE_APP_DATA"];
    if (folder === undefined) throw new Error("FAKE_APP_DATA gives no folder.");
    return folder;
  }
  setPath(): void {}
  requestSingleInstanceLock(): boolean {
    return true;
  }
  whenReady(): Promise<void> {
    return Promise.resolve();
  }
  exit(code: number): void {
    exits.push(code);
  }
  quit(): void {}
}
export const app: FakeApp = new FakeApp();

export const dialog: { showErrorBox(): void } = { showErrorBox: (): void => undefined };
