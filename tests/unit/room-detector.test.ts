// The room UI lives ONLY on the room overview screen (/{lang}/cs2/room/{id}
// with no sub-page). Bug report: the tactical panel stayed visible, or mounted
// on a direct visit, on a room's scoreboard page, where it does not belong.
// Every mount point (the watcher, the initial mount, the remount message) goes
// through parseOverviewMatchIdFromUrl; the permissive parseMatchIdFromUrl is an
// internal building block and does not gate the UI on its own.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  parseMatchIdFromUrl,
  parseOverviewMatchIdFromUrl,
  RoomNavigationWatcher,
} from "../../src/content/room/room-detector";

const ROOM = "https://www.faceit.com/ru/cs2/room/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ID = "1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function setPageUrl(url: string): void {
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(url);
}

describe("parseOverviewMatchIdFromUrl", () => {
  it("returns the id on a room overview (with a trailing slash, query or hash too)", () => {
    expect(parseOverviewMatchIdFromUrl(ROOM)).toBe(ID);
    expect(parseOverviewMatchIdFromUrl(ROOM + "/")).toBe(ID);
    expect(parseOverviewMatchIdFromUrl(ROOM + "?tab=x#y")).toBe(ID);
  });

  it("returns null on room sub-pages (the scoreboard and deeper)", () => {
    expect(parseOverviewMatchIdFromUrl(ROOM + "/scoreboard")).toBeNull();
    expect(parseOverviewMatchIdFromUrl(ROOM + "/scoreboard/duels")).toBeNull();
  });

  it("returns null outside a room", () => {
    expect(parseOverviewMatchIdFromUrl("https://www.faceit.com/ru/cs2/rank")).toBeNull();
    expect(parseOverviewMatchIdFromUrl("https://example.com/ru/cs2/room/1-x")).toBeNull();
  });

  it("parseMatchIdFromUrl stays permissive: it is the low-level parse the overview gate builds on", () => {
    expect(parseMatchIdFromUrl(ROOM + "/scoreboard")).toBe(ID);
  });
});

describe("RoomNavigationWatcher — overview only", () => {
  const originalUrl = window.location.href;
  let watcher: RoomNavigationWatcher | null = null;

  beforeEach(() => {
    document.body.innerHTML = "";
  });
  afterEach(() => {
    watcher?.stop();
    watcher = null;
    setPageUrl(originalUrl);
  });

  const settle = () => new Promise((r) => setTimeout(r, 80));

  it("room → scoreboard reports null (the panel is removed), and back reports the id again", async () => {
    setPageUrl(ROOM);
    const calls: (string | null)[] = [];
    watcher = new RoomNavigationWatcher((id) => calls.push(id));
    watcher.start();
    expect(calls).toEqual([ID]);

    history.pushState({}, "", ROOM + "/scoreboard");
    await settle();
    expect(calls).toEqual([ID, null]);

    history.pushState({}, "", ROOM);
    await settle();
    expect(calls).toEqual([ID, null, ID]);

    // Navigating out of the room entirely also removes the UI.
    history.pushState({}, "", "https://www.faceit.com/ru/matchmaking");
    await settle();
    expect(calls).toEqual([ID, null, ID, null]);
  });

  it("landing directly on a scoreboard reports no match at all", () => {
    setPageUrl(ROOM + "/scoreboard");
    const calls: (string | null)[] = [];
    watcher = new RoomNavigationWatcher((id) => calls.push(id));
    watcher.start();
    expect(calls).toEqual([]);
  });

  it("start() reports the current page EXACTLY once, including after a restart", async () => {
    // The entry point keeps exactly one way into mounting: watcher.start(). It
    // used to duplicate that with an explicit listener call, because a restart
    // on the same page reported nothing, and because of that a cold room load
    // mounted the room UI TWICE (two match calls and two roster calls, meaning
    // twenty scout profiles per refresh).
    setPageUrl(ROOM);
    const calls: (string | null)[] = [];
    watcher = new RoomNavigationWatcher((id) => calls.push(id));
    watcher.start();
    expect(calls).toEqual([ID]);

    // Turning the gate off and back on ON THE SAME PAGE must bring the UI up
    // again: the baseline is reset on start.
    watcher.stop();
    watcher.start();
    expect(calls).toEqual([ID, ID]);
  });

  it("the room listener sees transitions the overview listener never sees", async () => {
    // Satellites of the room UI (the average-ELO badges) also live on a room's
    // sub-pages. Under the strict id, the route scoreboard → player profile →
    // back to scoreboard is null → null → null, meaning NO events at all:
    // without the permissive listener a satellite would learn neither that it
    // had left nor that it had returned.
    setPageUrl(ROOM + "/scoreboard");
    const overview: (string | null)[] = [];
    const room: (string | null)[] = [];
    watcher = new RoomNavigationWatcher(
      (id) => overview.push(id),
      (id) => room.push(id),
    );
    watcher.start();
    expect(overview).toEqual([]);
    expect(room).toEqual([ID]);

    history.pushState({}, "", "https://www.faceit.com/ru/players/someone");
    await settle();
    expect(overview).toEqual([]); // the overview listener stays silent...
    expect(room).toEqual([ID, null]); // ...while the room listener was told we left

    history.pushState({}, "", ROOM + "/scoreboard");
    await settle();
    expect(overview).toEqual([]);
    expect(room).toEqual([ID, null, ID]); // and that we came back
  });

  it("overview ↔ scoreboard within one room does NOT disturb the room listener", async () => {
    setPageUrl(ROOM);
    const room: (string | null)[] = [];
    watcher = new RoomNavigationWatcher(
      () => {},
      (id) => room.push(id),
    );
    watcher.start();
    expect(room).toEqual([ID]);

    history.pushState({}, "", ROOM + "/scoreboard");
    await settle();
    expect(room).toEqual([ID]); // the same room: the badges are not remounted
  });
});
