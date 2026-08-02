import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A cold load of a room page (a refresh, an external link, or a restored tab)
// must bring the room UI up EXACTLY ONCE. Every extra mount is another match
// call and another roster call, and the latter pulls a scout profile for EACH of
// ten players from the backend.
//
// The existing navigation tests did not catch this, because there
// RoomNavigationWatcher is mocked with a start() that does nothing. Here the
// mock mirrors the real one (start → check), so a double call is visible.

let currentUrl = "https://www.faceit.com/ru/cs2/room/match-A";

const mountRoomInlineLayer = vi.fn(() => ({ refresh: vi.fn(), destroy: vi.fn() }));

const parseRoom = (): string | null => /\/room\/([^/?#]+)/.exec(currentUrl)?.[1] ?? null;
const parseOverview = (): string | null =>
  /\/room\/([^/?#]+)\/?$/.exec(currentUrl)?.[1] ?? null;

const watchers: Array<{ start(): void; stop(): void }> = [];

vi.mock("../../src/content/room/room-detector", () => ({
  parseMatchIdFromUrl: () => parseRoom(),
  parseOverviewMatchIdFromUrl: () => parseOverview(),
  // A copy of the real state machine (room-detector.ts::check and ::start).
  RoomNavigationWatcher: class {
    private current: string | null = null;
    private currentRoom: string | null = null;
    constructor(
      private readonly listener: (id: string | null) => void,
      private readonly roomListener?: (id: string | null) => void,
    ) {
      watchers.push(this);
    }
    start(): void {
      this.current = null;
      this.currentRoom = null;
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
  fetchMatchTeamElo: vi.fn(async () => null),
}));
vi.mock("../../src/content/room/team-elo-badge", () => ({
  applyTeamEloBadges: vi.fn(() => 0),
  clearTeamEloBadges: vi.fn(),
}));
vi.mock("../../src/content/room/room-overlay", () => ({
  mountRoomOverlay: vi.fn(async () => ({ destroy: vi.fn() })),
}));
vi.mock("../../src/content/room/room-inline-layer", () => ({
  mountRoomInlineLayer,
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
vi.mock("../../src/content/room/faceit-audit", () => ({
  auditFaceitRoom: vi.fn(() => ({})),
  formatAudit: vi.fn(() => ""),
}));

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function bootAt(url: string): Promise<void> {
  currentUrl = url;
  watchers.length = 0;
  mountRoomInlineLayer.mockClear();
  vi.resetModules();
  await import("../../src/content/room/index");
  await tick(); // the gate read storage and called hooks.start()
}

beforeEach(() => {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { onMessage: { addListener: vi.fn() } },
    storage: {
      local: { get: vi.fn(async () => ({})) },
      onChanged: { addListener: vi.fn() },
    },
  };
});

afterEach(() => {
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
});

describe("cold load of a room", () => {
  it("mounts the room UI exactly once on the overview", async () => {
    await bootAt("https://www.faceit.com/ru/cs2/room/match-A");
    expect(mountRoomInlineLayer).toHaveBeenCalledTimes(1);
  });

  it("does not mount the room UI on a room sub-page", async () => {
    await bootAt("https://www.faceit.com/ru/cs2/room/match-A/scoreboard");
    expect(mountRoomInlineLayer).not.toHaveBeenCalled();
  });

  it("does not mount the room UI outside a room", async () => {
    await bootAt("https://www.faceit.com/ru/cs2/");
    expect(mountRoomInlineLayer).not.toHaveBeenCalled();
  });
});
