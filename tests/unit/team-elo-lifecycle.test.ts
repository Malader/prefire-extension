import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The average-ELO badges live SEPARATELY from the room UI: they have to survive
// navigating between a room's overview and its scoreboard, and they have to be
// REMOVED TOGETHER WITH THEIR WATCHER when the user leaves the room.
//
// The trap: RoomNavigationWatcher reports only the room overview, so going from
// a room's scoreboard to the home page arrives as null → null, which is to say
// it does not arrive at all. Without self-removal, a document-wide
// MutationObserver and a three-second interval would stay alive for the rest of
// the session.

let currentUrl = "https://www.faceit.com/ru/cs2/room/match-A";

const captured: {
  onMatch: ((matchId: string | null) => void) | null;
  /** Run the real watcher's check() against the current URL. */
  navigate: (() => void) | null;
} = { onMatch: null, navigate: null };

const observers: Array<{ disconnect: ReturnType<typeof vi.fn> }> = [];

const parseRoom = (): string | null => /\/room\/([^/?#]+)/.exec(currentUrl)?.[1] ?? null;
const parseOverview = (): string | null =>
  /\/room\/([^/?#]+)\/?$/.exec(currentUrl)?.[1] ?? null;

vi.mock("../../src/content/room/room-detector", () => ({
  // Permissive parse: the overview AND a room's sub-pages.
  parseMatchIdFromUrl: () => parseRoom(),
  // Strict: the overview only.
  parseOverviewMatchIdFromUrl: () => parseOverview(),
  // The mock mirrors BOTH state machines of the real watcher (see
  // room-detector.ts::check and its own tests), otherwise the "returned to a
  // sub-page" test would only prove that the mock called the callback.
  RoomNavigationWatcher: class {
    private current: string | null = null;
    private currentRoom: string | null = null;
    constructor(
      private readonly listener: (id: string | null) => void,
      private readonly roomListener?: (id: string | null) => void,
    ) {
      captured.onMatch = listener;
      captured.navigate = () => this.check();
    }
    start(): void {
      this.check();
    }
    stop(): void {}
    private check(): void {
      if (this.roomListener) {
        const room = parseRoom();
        if (room !== this.currentRoom) {
          this.currentRoom = room;
          this.roomListener(room);
        }
      }
      const next = parseOverview();
      if (next !== this.current) {
        this.current = next;
        this.listener(next);
      }
    }
  },
}));

vi.mock("../../src/content/room/faceit-internal-api", () => ({
  fetchMatchTeamElo: vi.fn(async () => ({
    faction1: { name: "alpha", avg: 2000, known: 5, size: 5 },
    faction2: { name: "beta", avg: 1500, known: 5, size: 5 },
  })),
}));

const applyTeamEloBadges = vi.fn(() => 1);
const clearTeamEloBadges = vi.fn();
vi.mock("../../src/content/room/team-elo-badge", () => ({
  applyTeamEloBadges,
  clearTeamEloBadges,
}));

vi.mock("../../src/content/room/room-overlay", () => ({
  mountRoomOverlay: vi.fn(async () => ({ destroy: vi.fn() })),
}));
vi.mock("../../src/content/room/room-inline-layer", () => ({
  mountRoomInlineLayer: vi.fn(() => ({ refresh: vi.fn(), destroy: vi.fn() })),
  rosterCellForPlayer: vi.fn(() => null),
}));
vi.mock("../../src/content/room/room-replay-panel", () => ({
  mountRoomReplayPanel: vi.fn(() => ({
    setRoster: vi.fn(),
    setRoomMap: vi.fn(),
    showPlayer: vi.fn(),
    destroy: vi.fn(),
  })),
}));
vi.mock("../../src/content/room/roster-scrape", () => ({
  scrapeRoomRoster: vi.fn(() => new Map()),
}));
vi.mock("../../src/content/room/connect-copy", () => ({
  mountConnectCopy: vi.fn(() => ({ destroy: vi.fn() })),
}));
vi.mock("../../src/content/room/position-picker", () => ({
  mountPositionPicker: vi.fn(() => ({ destroy: vi.fn() })),
}));
// The map predictor is a separate feature with its own watcher and its OWN
// lifecycle (removing it on the scoreboard is correct); only team-elo is tested
// here.
vi.mock("../../src/content/room/map-predictor", () => ({
  mountMapPredictor: vi.fn(() => ({ destroy: vi.fn() })),
}));
vi.mock("../../src/content/room/faceit-audit", () => ({
  auditFaceitRoom: vi.fn(() => ({})),
  formatAudit: vi.fn(() => ""),
}));

/** Advance microtasks, and time where needed, on fake timers. The fake timers
 *  are installed BEFORE the module is imported: team-elo's safety-net interval
 *  is created inside a .then(), and a timer created under real timers cannot be
 *  intercepted by swapping them later. */
async function tick(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

/** A client-side navigation: change the URL and run the watcher, exactly as the
 *  real check() does on pushState, popstate or a mutation. */
async function goTo(url: string): Promise<void> {
  currentUrl = url;
  captured.navigate!();
  await tick();
}

beforeEach(async () => {
  vi.useFakeTimers();
  captured.onMatch = null;
  captured.navigate = null;
  observers.length = 0;
  // Start OUTSIDE a room so the gate brings nothing up by itself: each test
  // enters a room with an explicit goTo and sees clean counters.
  currentUrl = "https://www.faceit.com/ru/cs2/";

  class TrackedObserver {
    disconnect = vi.fn();
    observe(): void {}
    constructor() {
      observers.push(this);
    }
  }
  vi.stubGlobal("MutationObserver", TrackedObserver);

  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { onMessage: { addListener: vi.fn() } },
    storage: {
      local: { get: vi.fn(async () => ({})) },
      onChanged: { addListener: vi.fn() },
    },
  };
  vi.resetModules();
  await import("../../src/content/room/index");
  await tick(); // the gate read storage and called hooks.start()
  expect(captured.navigate).not.toBeNull();
  applyTeamEloBadges.mockClear();
  clearTeamEloBadges.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
});

describe("average-ELO watcher — lifecycle around client-side navigation", () => {
  it("survives going from the overview to the scoreboard of the same room", async () => {
    await goTo("https://www.faceit.com/ru/cs2/room/match-A");
    expect(applyTeamEloBadges).toHaveBeenCalled();
    const observerCount = observers.length;

    // The same room: the strict parse yields null (the room UI is removed), but
    // the permissive one yields the same id, so the badges and their watcher
    // stay.
    await goTo("https://www.faceit.com/ru/cs2/room/match-A/scoreboard");
    expect(observers).toHaveLength(observerCount);
    expect(observers.every((o) => !o.disconnect.mock.calls.length)).toBe(true);
  });

  it("removes its observers when navigation leaves the room from a sub-page", async () => {
    await goTo("https://www.faceit.com/ru/cs2/room/match-A");
    const eloObserver = observers[observers.length - 1];
    await goTo("https://www.faceit.com/ru/cs2/room/match-A/scoreboard");

    // Scoreboard → home page: for the STRICT parse this is null → null, so
    // onMatch is never called. Without the permissive listener the document-wide
    // MutationObserver and the three-second interval would live on for the rest
    // of the session.
    await goTo("https://www.faceit.com/ru/cs2/");
    expect(clearTeamEloBadges).toHaveBeenCalled();
    expect(eloObserver.disconnect).toHaveBeenCalled();
  });

  it("comes back on a room SUB-PAGE, which the overview watcher never fires for", async () => {
    // The trickiest route: overview → scoreboard → player profile → back to the
    // scoreboard. The strict parse yields null on all three later steps, so
    // onMatch is called neither on leaving nor on returning, and the badges have
    // to be restored by something watching the PERMISSIVE room id.
    await goTo("https://www.faceit.com/ru/cs2/room/match-A");
    expect(applyTeamEloBadges).toHaveBeenCalled();

    await goTo("https://www.faceit.com/ru/cs2/room/match-A/scoreboard");
    await goTo("https://www.faceit.com/ru/players/foo");
    expect(clearTeamEloBadges).toHaveBeenCalled();

    applyTeamEloBadges.mockClear();
    await goTo("https://www.faceit.com/ru/cs2/room/match-A/scoreboard");
    expect(applyTeamEloBadges).toHaveBeenCalled();
  });

  it("restarts on a DIFFERENT room", async () => {
    await goTo("https://www.faceit.com/ru/cs2/room/match-A");
    const firstObserver = observers[observers.length - 1];

    applyTeamEloBadges.mockClear();
    await goTo("https://www.faceit.com/ru/cs2/room/match-B");
    expect(firstObserver.disconnect).toHaveBeenCalled(); // the previous one was removed
    expect(applyTeamEloBadges).toHaveBeenCalled(); // a new one was mounted
  });
});
