import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";

// USER-REPORTED BUG: the options toggle «Enable overlay on player profiles»
// was OFF, yet visiting a player profile still mounted the overlay and loaded
// data. The profile entry point must honour `profileOverlayEnabled` exactly
// like the master kill-switch: OFF → nothing mounts (no overlay, no fetches);
// live OFF → mounted UI tears down; live ON → boots again without a reload.
// It must also consume `profileDefaultState` (sidebar / chip / hidden).
// Mirrors the mocking pattern of room-index-disabled.test.ts.

interface FakeShell {
  destroy: ReturnType<typeof vi.fn>;
}

const captured: {
  watcher: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } | null;
  overlayMounts: Array<{ nickname: string; shell: FakeShell; onClose?: () => void }>;
  chips: Array<{
    nickname: string;
    onExpand: () => void;
    destroy: ReturnType<typeof vi.fn>;
  }>;
} = { watcher: null, overlayMounts: [], chips: [] };

vi.mock("../../src/content/profile/profile-detector", () => ({
  parseNicknameFromUrl: () => "Nomad",
  ProfileNavigationWatcher: class {
    start = vi.fn();
    stop = vi.fn();
    constructor(_cb: (nickname: string | null) => void) {
      captured.watcher = this;
    }
  },
}));

vi.mock("../../src/content/profile/profile-overlay", () => ({
  mountProfileOverlay: vi.fn((nickname: string, config?: { onClose?: () => void }) => {
    const shell: FakeShell = { destroy: vi.fn() };
    captured.overlayMounts.push({ nickname, shell, onClose: config?.onClose });
    return Promise.resolve(shell);
  }),
}));

vi.mock("../../src/content/profile/profile-chip", () => ({
  mountProfileChip: vi.fn(
    (nickname: string, config: { onExpand: () => void }) => {
      const chip = { nickname, onExpand: config.onExpand, destroy: vi.fn() };
      captured.chips.push(chip);
      return { host: document.createElement("div"), destroy: chip.destroy };
    },
  ),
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
/** Current typed-settings blob the storage stub serves. */
let blob: Record<string, unknown> = {};

function fireChange(newValue: unknown): void {
  for (const l of changeListeners) l({ [SETTINGS_STORAGE_KEY]: { newValue } }, "local");
}

/** Let the gate's initial read, the 120ms open-debounce and the default-state
 *  read all land (real timers, mirrors how the page actually behaves). */
function settle(ms = 200): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function importEntryPoint(): Promise<void> {
  vi.resetModules();
  await import("../../src/content/profile/index");
}

describe("profile content script — profileOverlayEnabled gate + default state", () => {
  beforeEach(() => {
    captured.watcher = null;
    captured.overlayMounts.length = 0;
    captured.chips.length = 0;
    changeListeners = [];
    messageListeners = [];
    blob = {};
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
          get: vi.fn(async () => ({ [SETTINGS_STORAGE_KEY]: blob })),
        },
        onChanged: {
          addListener: (l: ChangeListener) => {
            changeListeners.push(l);
          },
        },
      },
    };
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("mounts NOTHING on a profile page while profileOverlayEnabled is false (the reported bug)", async () => {
    blob = { extensionEnabled: true, profileOverlayEnabled: false };
    await importEntryPoint();
    await settle();
    expect(captured.overlayMounts).toHaveLength(0); // no overlay → no fetches
    expect(captured.chips).toHaveLength(0);
    expect(captured.watcher!.start).not.toHaveBeenCalled();
  });

  it("mounts the overlay by default (empty blob → enabled, sidebar)", async () => {
    await importEntryPoint();
    await settle();
    expect(captured.watcher!.start).toHaveBeenCalledTimes(1);
    expect(captured.overlayMounts).toHaveLength(1);
    expect(captured.overlayMounts[0].nickname).toBe("Nomad");
  });

  it("live OFF tears down the overlay and watcher; live ON boots again — no reload", async () => {
    await importEntryPoint();
    await settle();
    const first = captured.overlayMounts[0];
    expect(first.shell.destroy).not.toHaveBeenCalled();

    fireChange({ extensionEnabled: true, profileOverlayEnabled: false });
    await settle();
    expect(captured.watcher!.stop).toHaveBeenCalledTimes(1);
    expect(first.shell.destroy).toHaveBeenCalled();

    fireChange({ extensionEnabled: true, profileOverlayEnabled: true });
    await settle();
    expect(captured.watcher!.start).toHaveBeenCalledTimes(2);
    expect(captured.overlayMounts).toHaveLength(2); // fresh mount, same page
  });

  it("profileDefaultState:'chip' mounts the mini-chip; expanding it opens the overlay", async () => {
    blob = { profileDefaultState: "chip" };
    await importEntryPoint();
    await settle();
    expect(captured.overlayMounts).toHaveLength(0);
    expect(captured.chips).toHaveLength(1);
    expect(captured.chips[0].nickname).toBe("Nomad");

    captured.chips[0].onExpand();
    await settle(50);
    expect(captured.chips[0].destroy).toHaveBeenCalled();
    expect(captured.overlayMounts).toHaveLength(1);
    expect(captured.overlayMounts[0].nickname).toBe("Nomad");
  });

  // USER-REPORTED BUG: in mini-chip mode, going chip → panel → close left
  // NOTHING behind until the page was reloaded. Closing the expanded panel has
  // to collapse it back into the chip rather than into nothing.
  it("closing the expanded panel in chip mode brings the mini-chip back", async () => {
    blob = { profileDefaultState: "chip" };
    await importEntryPoint();
    await settle();
    expect(captured.chips).toHaveLength(1);

    captured.chips[0].onExpand();
    await settle(50);
    expect(captured.overlayMounts).toHaveLength(1);

    captured.overlayMounts[0].onClose?.(); // the user clicks close
    await settle(50);
    expect(captured.overlayMounts[0].shell.destroy).toHaveBeenCalled();
    expect(captured.chips).toHaveLength(2); // the chip is back
    expect(captured.chips[1].nickname).toBe("Nomad");

    // And repeat the cycle: the chip expands into the panel again.
    captured.chips[1].onExpand();
    await settle(50);
    expect(captured.overlayMounts).toHaveLength(2);
  });

  it("closing the sidebar in the default (sidebar) mode still removes everything", async () => {
    await importEntryPoint();
    await settle();
    expect(captured.overlayMounts).toHaveLength(1);

    captured.overlayMounts[0].onClose?.();
    await settle(50);
    expect(captured.overlayMounts[0].shell.destroy).toHaveBeenCalled();
    expect(captured.chips).toHaveLength(0); // sidebar mode: no chip appears
  });

  it("profileDefaultState:'hidden' mounts nothing but keeps the watcher running", async () => {
    blob = { profileDefaultState: "hidden" };
    await importEntryPoint();
    await settle();
    expect(captured.overlayMounts).toHaveLength(0);
    expect(captured.chips).toHaveLength(0);
    expect(captured.watcher!.start).toHaveBeenCalledTimes(1);
  });

  it("live OFF removes a mounted mini-chip too", async () => {
    blob = { profileDefaultState: "chip" };
    await importEntryPoint();
    await settle();
    expect(captured.chips).toHaveLength(1);

    fireChange({ extensionEnabled: true, profileOverlayEnabled: false });
    await settle(50);
    expect(captured.chips[0].destroy).toHaveBeenCalled();
  });

  it("refuses the explicit remount message while the feature is disabled", async () => {
    blob = { profileOverlayEnabled: false };
    await importEntryPoint();
    await settle();
    const responses: unknown[] = [];
    for (const l of messageListeners) {
      l({ kind: "remount_overlay" }, {}, (res) => responses.push(res));
    }
    expect(responses).toContainEqual({ ok: false, error: "not a player profile URL" });
    expect(captured.overlayMounts).toHaveLength(0);
  });
});
