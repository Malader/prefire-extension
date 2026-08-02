import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The room content script (src/content/room/index.ts) mounts the scout panel
// asynchronously: mountRoomOverlay awaits get_match / list_maps before the
// caller adopts the shell. If the user SPA-navigates away (or into another
// room) while that mount is in flight, the resolved panel must be destroyed,
// not adopted onto the wrong page. These tests drive the navigation callback
// directly with all room modules mocked.

interface FakeShell {
  destroy: ReturnType<typeof vi.fn>;
}

const captured: {
  onMatch: ((matchId: string | null) => void) | null;
  inlineConfigs: Array<{ onDetails: (playerId: string) => void }>;
} = { onMatch: null, inlineConfigs: [] };

const pendingMounts: Array<{ resolve: (s: FakeShell) => void; shell: FakeShell }> = [];

vi.mock("../../src/content/room/room-detector", () => ({
  parseOverviewMatchIdFromUrl: () => null,
  parseMatchIdFromUrl: () => null,
  RoomNavigationWatcher: class {
    constructor(cb: (matchId: string | null) => void) {
      captured.onMatch = cb;
    }
    start(): void {}
    stop(): void {}
  },
}));

// team-elo calls match/v2 itself when entering a room; these tests have no network.
vi.mock("../../src/content/room/faceit-internal-api", () => ({
  fetchMatchTeamElo: vi.fn(async () => null),
}));

vi.mock("../../src/content/room/room-overlay", () => ({
  mountRoomOverlay: vi.fn(() => {
    const shell: FakeShell = { destroy: vi.fn() };
    return new Promise<FakeShell>((resolve) => {
      pendingMounts.push({ resolve, shell });
    });
  }),
}));

vi.mock("../../src/content/room/room-inline-layer", () => ({
  mountRoomInlineLayer: vi.fn((_matchId: string, config: { onDetails: (playerId: string) => void }) => {
    captured.inlineConfigs.push(config);
    return { refresh: vi.fn(), destroy: vi.fn() };
  }),
}));

vi.mock("../../src/content/room/room-replay-panel", () => ({
  mountRoomReplayPanel: vi.fn(() => ({
    setRoster: vi.fn(),
    showPlayer: vi.fn(),
    destroy: vi.fn(),
  })),
}));

vi.mock("../../src/content/room/roster-scrape", () => ({
  scrapeRoomRoster: vi.fn(() => new Map()),
}));

vi.mock("../../src/content/room/faceit-audit", () => ({
  auditFaceitRoom: vi.fn(() => ({})),
  formatAudit: vi.fn(() => ""),
}));

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

describe("room content script — SPA navigation invalidates in-flight panel mounts", () => {
  beforeEach(async () => {
    captured.onMatch = null;
    captured.inlineConfigs.length = 0;
    pendingMounts.length = 0;
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: { onMessage: { addListener: vi.fn() } },
      // Master kill-switch gate (enabled-gate.ts): empty store → default
      // enabled. These tests drive the navigation callback directly.
      storage: {
        local: { get: vi.fn(async () => ({})) },
        onChanged: { addListener: vi.fn() },
      },
    };
    vi.resetModules();
    await import("../../src/content/room/index");
    expect(captured.onMatch).not.toBeNull();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("destroys a panel that resolves after the user navigated away from the room", async () => {
    captured.onMatch!("match-A"); // enter the room overview
    expect(captured.inlineConfigs).toHaveLength(1);

    captured.inlineConfigs[0].onDetails("player-1"); // user opens the scout panel
    expect(pendingMounts).toHaveLength(1);

    captured.onMatch!(null); // SPA-navigate away (e.g. /room/X/scoreboard) mid-mount

    const a = pendingMounts[0];
    a.resolve(a.shell);
    await tick();
    expect(a.shell.destroy).toHaveBeenCalled();
  });

  it("destroys room A's in-flight panel on a fast room-A → room-B jump, but adopts room B's", async () => {
    captured.onMatch!("match-A");
    captured.inlineConfigs[0].onDetails("player-1");
    expect(pendingMounts).toHaveLength(1);

    captured.onMatch!("match-B"); // straight into another room before the mount resolves

    const a = pendingMounts[0];
    a.resolve(a.shell);
    await tick();
    expect(a.shell.destroy).toHaveBeenCalled();

    // A panel opened in room B afterwards is adopted normally.
    expect(captured.inlineConfigs).toHaveLength(2);
    captured.inlineConfigs[1].onDetails("player-2");
    expect(pendingMounts).toHaveLength(2);
    const b = pendingMounts[1];
    b.resolve(b.shell);
    await tick();
    expect(b.shell.destroy).not.toHaveBeenCalled();
  });
});
