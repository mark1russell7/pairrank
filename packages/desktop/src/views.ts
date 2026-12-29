/**
 * The views of the sites in the main process. Each slot of the page has tabs, and each tab is a `WebContentsView`. The
 * first tab shows the site of the load. The page lays out the slots, and sends the box of each slot. This module puts
 * the open tab of each slot on its box, and sends the events of each load and the pages of each slot.
 *
 * Each tab has a lock (`siteLock` of `@pairrank/surfaces`), and the lock holds the rule. Each load starts locked. After
 * the first load of a tab, a locked slot blocks each navigation of the site to another page, and each new window. An
 * unlocked slot lets the site navigate, and opens each new window of the site as a new tab of the slot. The actions of
 * the person (Back, Forward, Return to the site, tabs) work in the two states.
 */
import { allowsSiteNavigation, failureOf, returnsKeys, siteViewPreferences } from "@mark1russell7/desktop";
import type { Rect } from "@mark1russell7/layout-contract";
import { type BrowseState, type LoadId, type SiteLock, type SlotAction, type SlotHost, type SlotId, type SurfaceEvent, type TabId, lockStops, refusalOf, siteLock } from "@pairrank/surfaces";
import { type BaseWindow, WebContentsView } from "electron";
import { MAX_TABS, SITE_PARTITION, armsLock, navigationOf, tabAfterClose, viewBounds } from "./index.ts";

/** The views of the sites of one window. */
export interface SiteViews extends SlotHost {
  /** This function removes each view, and closes its page. */
  dispose(): void;
}

/** A tab of a slot. */
interface Tab {
  readonly id: TabId;
  readonly view: WebContentsView;
  /** The lock of the tab. The locks of the tabs of a slot get each `lock` and `unlock` of the person together. */
  readonly lock: SiteLock;
}

/** A slot: its tabs and its open load. */
interface Entry {
  /** The tabs, in their order. The first tab is the tab of the site, and it stays for each load. */
  readonly tabs: Tab[];
  active: TabId;
  /** The number of the next new tab. */
  next: TabId;
  load: LoadId;
  /** The address of the open load, or `undefined` after a clear. */
  url: string | undefined;
  /** The open load sent `shown` or `failed`, so a later address change is a navigation. */
  ended: boolean;
  /** The first load of the site ended. Until then, the history of the tab starts at its last page. */
  settled: boolean;
  /** The last box of the slot, or `undefined` for a hidden slot. */
  box: Rect | undefined;
}

/**
 * This function makes the views of the sites of a window. `send` gives each event to the page. `focusPage` gives the
 * keys back to the page of the app. `zoom` gives the zoom factor of the page at the time of the call. The page sends each box again after a
 * change of the zoom, because the change resizes its window.
 */
export function siteViews(window: BaseWindow, send: (event: SurfaceEvent) => void, focusPage: () => void, zoom: () => number): SiteViews {
  const entries = new Map<SlotId, Entry>();
  const open = (entry: Entry): boolean => entry.url !== undefined;
  /** This function gives the tab of the site of a slot. */
  const siteOf = (entry: Entry): Tab => entry.tabs[0] as Tab;
  const activeOf = (entry: Entry): Tab => entry.tabs.find((tab) => tab.id === entry.active) ?? siteOf(entry);

  /** This function gives the pages of a slot. */
  const browseOf = (entry: Entry): BrowseState => {
    const history = activeOf(entry).view.webContents.navigationHistory;
    // The tab of the site keeps the pages of the earlier site until the first load of the new site ends
    const fresh = entry.active === 0 && !entry.settled;
    return {
      locked: siteOf(entry).lock.locked,
      tabs: entry.tabs.map(({ id, view }) => {
        const contents = view.webContents;
        // The first tab keeps the address of an earlier load until the new load navigates
        const url = id === 0 && !entry.ended ? (entry.url ?? "") : contents.getURL();
        const title = contents.getTitle();
        return { id, url, ...(title === "" || title === url ? {} : { title }), loading: contents.isLoading() };
      }),
      active: entry.active,
      back: !fresh && history.canGoBack(),
      forward: !fresh && history.canGoForward(),
      pages: true,
    };
  };

  /** This function sends the pages of a slot after a change. */
  const changed = (slot: SlotId, entry: Entry): void => {
    if (open(entry)) send({ type: "browse", slot, load: entry.load, browse: browseOf(entry) });
  };

  /** This function puts the open tab of a slot on its box, and hides the other tabs. */
  const layout = (entry: Entry): void => {
    const box = entry.box;
    for (const tab of entry.tabs) {
      if (box === undefined || tab.id !== entry.active) {
        tab.view.setVisible(false);
        continue;
      }
      tab.view.setBounds(viewBounds(box, zoom()));
      tab.view.setVisible(true);
    }
  };

  /** This function removes a tab from the window, and closes its page. */
  const destroy = (tab: Tab): void => {
    tab.lock.stop();
    if (!window.isDestroyed()) window.contentView.removeChildView(tab.view);
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
  };

  /** This function closes each tab of a slot except the tab of the site, and shows the tab of the site. */
  const closeOthers = (entry: Entry): void => {
    for (const tab of entry.tabs.splice(1)) destroy(tab);
    entry.active = 0;
    layout(entry);
  };

  /** This function starts a load that the person asked for. It is a new first load of the tab. */
  const navigate = (tab: Tab, url: string): void => {
    tab.lock.send("visit");
    // A failure comes as did-fail-load, so the promise of loadURL changes nothing
    void tab.view.webContents.loadURL(url).catch(() => undefined);
  };

  /** This function opens an address in a new tab of a slot. A slot with `MAX_TABS` tabs blocks it. */
  const openTab = (slot: SlotId, entry: Entry, url: string, select: boolean): void => {
    if (entry.tabs.length >= MAX_TABS) {
      send({ type: "blocked", slot, load: entry.load, blocked: { kind: "window", url } });
      return;
    }
    const tab = makeTab(slot, entry, entry.next);
    if (!siteOf(entry).lock.locked) tab.lock.send("unlock");
    entry.next += 1;
    entry.tabs.push(tab);
    if (select) entry.active = tab.id;
    layout(entry);
    navigate(tab, url);
    changed(slot, entry);
    // The page keeps the keys, so a key of the app does not go to the site
    focusPage();
  };

  /** This function makes a tab of a slot, with the rules of the lock. Only the tab of the site sends the events of the load. */
  const makeTab = (slot: SlotId, entry: Entry, id: TabId): Tab => {
    const view = new WebContentsView({ webPreferences: siteViewPreferences(SITE_PARTITION) });
    view.setVisible(false);
    const contents = view.webContents;
    const first = id === 0;
    const lock = siteLock({
      loading: () => contents.isDestroyed() || contents.isLoading(),
      // After the first load of the site, its history keeps each new page
      held: () => {
        if (!first || !open(entry) || entry.settled) return;
        entry.settled = true;
        if (current()) changed(slot, entry);
      },
    });
    const tab: Tab = { id, view, lock };
    /** This function tells if an event of the tab is for the open load. */
    const current = (): boolean => open(entry) && entry.tabs.includes(tab);

    /**
     * This function ends a load of the main frame of the tab. Until the first load of the site ends, its history starts at
     * the last page. Thus Back does not go to the site of an earlier load, or to the page before a redirect.
     */
    const loaded = (): void => {
      if (first && open(entry) && !entry.settled) contents.navigationHistory.clear();
    };

    contents.setWindowOpenHandler(({ url, disposition }) => {
      if (!current() || !allowsSiteNavigation(url)) return { action: "deny" };
      if (lockStops(lock.state, "window")) send({ type: "blocked", slot, load: entry.load, blocked: { kind: "window", url } });
      else openTab(slot, entry, url, disposition !== "background-tab");
      // The slot opens the window as a tab, so Electron opens no window
      return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
      const decision = navigationOf(url, lock.state);
      if (decision === "allow") return;
      event.preventDefault();
      if (decision === "block" && current()) send({ type: "blocked", slot, load: entry.load, blocked: { kind: "page", url } });
    });
    contents.on("did-finish-load", () => {
      // The tab waits for a newer page, so this end is old: the end of an earlier site, or of a page that a script left
      if (contents.isWaitingForResponse()) return;
      loaded();
      if (first && open(entry) && !entry.ended) {
        entry.ended = true;
        send({ type: "shown", slot, load: entry.load, url: contents.getURL(), title: contents.getTitle() });
      }
      if (current()) changed(slot, entry);
    });
    contents.on("did-fail-load", (_event, code, text, url, mainFrame) => {
      const reason = failureOf(code);
      if (!mainFrame || reason === undefined) return;
      loaded();
      if (first && open(entry) && !entry.ended) {
        entry.ended = true;
        send({ type: "failed", slot, load: entry.load, url, reason, detail: `${text} (${code})` });
      }
      if (current()) changed(slot, entry);
    });
    contents.on("did-navigate", (_event, url) => {
      if (first && open(entry) && entry.ended) send({ type: "navigated", slot, load: entry.load, url });
      if (current()) changed(slot, entry);
    });
    contents.on("did-navigate-in-page", (_event, url, mainFrame) => {
      if (!mainFrame) return;
      if (first && open(entry) && entry.ended) send({ type: "navigated", slot, load: entry.load, url });
      if (current()) changed(slot, entry);
    });
    contents.on("page-title-updated", () => {
      if (current()) changed(slot, entry);
    });
    const update = (): void => {
      if (current()) changed(slot, entry);
    };
    contents.on("did-start-loading", update);
    contents.on("did-stop-loading", () => {
      lock.send("loaded");
      update();
    });
    contents.on("render-process-gone", (_event, details) => {
      if (!open(entry)) return;
      if (first) {
        entry.ended = true;
        send({ type: "failed", slot, load: entry.load, url: entry.url ?? "", reason: "crashed", detail: details.reason });
      } else if (current()) {
        changed(slot, entry);
      }
    });
    // A press of the person ends the first load at once, so the lock stops the next click on a link
    contents.on("input-event", (_event, input) => {
      if (armsLock(input.type)) lock.send("press");
    });
    contents.on("before-input-event", (event, input) => {
      if (!returnsKeys(input)) return;
      event.preventDefault();
      focusPage();
    });

    window.contentView.addChildView(view);
    return tab;
  };

  const entryOf = (slot: SlotId): Entry => {
    const found = entries.get(slot);
    if (found !== undefined) return found;
    const entry: Entry = { tabs: [], active: 0, next: 1, load: 0, url: undefined, ended: false, settled: false, box: undefined };
    entry.tabs.push(makeTab(slot, entry, 0));
    entries.set(slot, entry);
    return entry;
  };

  /** This function does an action of the person on the pages of a slot. */
  const act = (slot: SlotId, entry: Entry, action: SlotAction): void => {
    const tab = activeOf(entry);
    const history = tab.view.webContents.navigationHistory;
    switch (action.type) {
      case "lock":
        for (const each of entry.tabs) each.lock.send(action.locked ? "lock" : "unlock");
        changed(slot, entry);
        return;
      case "back":
        if (history.canGoBack()) history.goBack();
        return;
      case "forward":
        if (history.canGoForward()) history.goForward();
        return;
      case "home": {
        entry.active = 0;
        layout(entry);
        navigate(siteOf(entry), entry.url ?? "about:blank");
        changed(slot, entry);
        return;
      }
      case "select":
        if (!entry.tabs.some((each) => each.id === action.tab)) return;
        entry.active = action.tab;
        layout(entry);
        changed(slot, entry);
        return;
      case "close": {
        const closed = entry.tabs.find((each) => each.id === action.tab);
        if (closed === undefined || closed.id === 0) return;
        entry.active = tabAfterClose(
          entry.tabs.map((each) => each.id),
          entry.active,
          closed.id,
        );
        entry.tabs.splice(entry.tabs.indexOf(closed), 1);
        destroy(closed);
        layout(entry);
        changed(slot, entry);
        return;
      }
      case "open":
        if (!allowsSiteNavigation(action.url)) return;
        if (action.where === "tab") openTab(slot, entry, action.url, true);
        else navigate(tab, action.url);
        return;
    }
  };

  return {
    show(slot, url, load) {
      const reason = refusalOf(url);
      if (reason !== undefined) {
        send({ type: "failed", slot, load, url, reason });
        return;
      }
      const entry = entryOf(slot);
      closeOthers(entry);
      Object.assign(entry, { load, url, ended: false, settled: false });
      siteOf(entry).lock.send("show");
      send({ type: "loading", slot, load, url });
      changed(slot, entry);
      navigate(siteOf(entry), url);
      // The page keeps the keys, so a key of the app does not go to the site
      focusPage();
    },
    place(slot, box: Rect | undefined) {
      const entry = entries.get(slot) ?? (box === undefined ? undefined : entryOf(slot));
      if (entry === undefined) return;
      entry.box = box === undefined || box.w <= 0 || box.h <= 0 ? undefined : box;
      layout(entry);
    },
    clear(slot, load) {
      const entry = entries.get(slot);
      if (entry !== undefined) {
        closeOthers(entry);
        entry.url = undefined;
        siteOf(entry).view.setVisible(false);
        navigate(siteOf(entry), "about:blank");
      }
      send({ type: "cleared", slot, load });
    },
    act(slot, load, action) {
      const entry = entries.get(slot);
      if (entry === undefined || !open(entry) || entry.load !== load) return;
      act(slot, entry, action);
    },
    dispose() {
      for (const entry of entries.values()) for (const tab of entry.tabs) destroy(tab);
      entries.clear();
    },
  };
}
