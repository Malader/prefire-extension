import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";

// Master kill-switch, content side: the room entry point must not mount
// anything until `extensionEnabled` is read, must tear down EVERYTHING that is
// mounted (scout panel, inline layer, replay panel, navigation watcher) when
// the switch flips OFF, and must boot again, without a reload, when it flips
// back ON. Mirrors the mocking pattern of room-index-navigation.test.ts.

interface FakeShell {
  destroy: ReturnType<typeof vi.fn>;
}

const captured: {
  watcher: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } | null;
  inlineHandles: Array<{ destroy: ReturnType<typeof vi.fn> }>;
  inlineConfigs: Array<{ onDetails: (playerId: string) => void }>;
  replayPanels: Array<{ destroy: ReturnType<typeof vi.fn> }>;
} = { watcher: null, inlineHandles: [], inlineConfigs: [], replayPanels: [] };

const pendingMounts: Array<{ resolve: (s: FakeShell) => void; shell: FakeShell }> = [];

vi.mock("../../src/content/room/room-detector", () => ({
  parseOverviewMatchIdFromUrl: () => "match-A",
  parseMatchIdFromUrl: () => "match-A",
  RoomNavigationWatcher: class {
    stop = vi.fn();
    // The real start() resets the baseline and reports the current page
    // IMMEDIATELY (room-detector.ts). The mock has to do the same: a no-op here
    // once hid a double mount on a cold load.
    start = vi.fn(() => {
      this.cb("match-A");
    });
    constructor(private readonly cb: (matchId: string | null) => void) {
      captured.watcher = this;
    }
  },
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
  mountRoomInlineLayer: vi.fn(
    (_matchId: string, config: { onDetails: (playerId: string) => void }) => {
      const handle = { refresh: vi.fn(), destroy: vi.fn() };
      captured.inlineHandles.push(handle);
      captured.inlineConfigs.push(config);
      return handle;
    },
  ),
}));

vi.mock("../../src/content/room/room-replay-panel", () => ({
  mountRoomReplayPanel: vi.fn(() => {
    const panel = {
      setRoster: vi.fn(),
      setRoomMap: vi.fn(),
      showPlayer: vi.fn(),
      destroy: vi.fn(),
    };
    captured.replayPanels.push(panel);
    return panel;
  }),
}));

vi.mock("../../src/content/room/roster-scrape", () => ({
  scrapeRoomRoster: vi.fn(() => new Map()),
}));

vi.mock("../../src/content/room/faceit-audit", () => ({
  auditFaceitRoom: vi.fn(() => ({})),
  formatAudit: vi.fn(() => ""),
}));

type ChangeListener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string,
) => void;
type MessageListener = (
  req: unknown,
  sender: unknown,
  sendResponse: (res: unknown) => void,
) => boolean | undefined;

let changeListeners: ChangeListener[] = [];
let messageListeners: MessageListener[] = [];
// The initial settings read is resolved MANUALLY so tests can assert what
// happens strictly before/after it lands (an auto-resolved promise could race
// the import's own microtasks).
let resolveInitialGet: (v: Record<string, unknown>) => void = () => {};

function fireChange(newValue: unknown): void {
  for (const l of changeListeners) l({ [SETTINGS_STORAGE_KEY]: { newValue } }, "local");
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

/** Land the initial read with no stored blob → default enabled → gate starts. */
async function boot(): Promise<void> {
  resolveInitialGet({});
  await tick();
}

describe("room content script — master kill-switch live toggle", () => {
  beforeEach(async () => {
    captured.watcher = null;
    captured.inlineHandles.length = 0;
    captured.inlineConfigs.length = 0;
    captured.replayPanels.length = 0;
    pendingMounts.length = 0;
    changeListeners = [];
    messageListeners = [];
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        onMessage: {
          addListener: (l: MessageListener) => {
            messageListeners.push(l);
          },
        },
      },
      storage: {
        local: {
          get: vi.fn(
            () =>
              new Promise<Record<string, unknown>>((r) => {
                resolveInitialGet = r;
              }),
          ),
        },
        onChanged: {
          addListener: (l: ChangeListener) => {
            changeListeners.push(l);
          },
        },
      },
    };
    vi.resetModules();
    await import("../../src/content/room/index");
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("mounts nothing before the setting is read, then boots and mounts the room UI", async () => {
    await tick(); // give any stray microtasks a chance, the read has NOT landed yet
    expect(captured.inlineHandles).toHaveLength(0);
    expect(captured.watcher!.start).not.toHaveBeenCalled();
    await boot(); // initial storage read lands → gate starts
    expect(captured.watcher!.start).toHaveBeenCalledTimes(1);
    expect(captured.inlineHandles).toHaveLength(1);
    expect(captured.replayPanels).toHaveLength(1);
  });

  it("live OFF tears down the inline layer, replay panel, open scout panel and watcher; live ON boots again", async () => {
    await boot();
    // Open the detailed scout panel and let its async mount resolve.
    captured.inlineConfigs[0].onDetails("player-1");
    const mount = pendingMounts[0];
    mount.resolve(mount.shell);
    await tick();
    expect(mount.shell.destroy).not.toHaveBeenCalled();

    fireChange({ extensionEnabled: false });
    expect(captured.watcher!.stop).toHaveBeenCalledTimes(1);
    expect(captured.inlineHandles[0].destroy).toHaveBeenCalledTimes(1);
    expect(captured.replayPanels[0].destroy).toHaveBeenCalledTimes(1);
    expect(mount.shell.destroy).toHaveBeenCalledTimes(1);

    fireChange({ extensionEnabled: true });
    expect(captured.watcher!.start).toHaveBeenCalledTimes(2);
    expect(captured.inlineHandles).toHaveLength(2); // fresh mount, no reload needed
    expect(captured.replayPanels).toHaveLength(2);
  });

  it("destroys a scout panel whose mount resolves after the switch flipped OFF", async () => {
    await boot();
    captured.inlineConfigs[0].onDetails("player-1"); // mount in flight…
    fireChange({ extensionEnabled: false }); // …when the switch flips OFF
    const mount = pendingMounts[0];
    mount.resolve(mount.shell);
    await tick();
    expect(mount.shell.destroy).toHaveBeenCalled();
  });

  it("refuses the explicit remount message while disabled", async () => {
    await boot();
    fireChange({ extensionEnabled: false });
    const responses: unknown[] = [];
    for (const l of messageListeners) {
      l({ kind: "remount_overlay" }, {}, (res) => responses.push(res));
    }
    expect(responses).toContainEqual({ ok: false, error: "not a match room overview URL" });
    expect(pendingMounts).toHaveLength(0); // no overlay mount was started
  });

  // «Auto-show scout in match rooms» (options → roomScoutEnabled) is the room
  // UI's own feature switch and must gate mounting exactly like the master
  // kill-switch, same class of bug as the profile overlay toggle.
  it("never starts while roomScoutEnabled is false even though the master switch is on", async () => {
    resolveInitialGet({
      [SETTINGS_STORAGE_KEY]: { extensionEnabled: true, roomScoutEnabled: false },
    });
    await tick();
    expect(captured.watcher!.start).not.toHaveBeenCalled();
    expect(captured.inlineHandles).toHaveLength(0);
    expect(captured.replayPanels).toHaveLength(0);
  });

  it("live roomScoutEnabled OFF tears the room UI down; ON boots it again", async () => {
    await boot();
    expect(captured.inlineHandles).toHaveLength(1);

    fireChange({ extensionEnabled: true, roomScoutEnabled: false });
    expect(captured.watcher!.stop).toHaveBeenCalledTimes(1);
    expect(captured.inlineHandles[0].destroy).toHaveBeenCalledTimes(1);
    expect(captured.replayPanels[0].destroy).toHaveBeenCalledTimes(1);

    fireChange({ extensionEnabled: true, roomScoutEnabled: true });
    expect(captured.watcher!.start).toHaveBeenCalledTimes(2);
    expect(captured.inlineHandles).toHaveLength(2);
  });
});
