import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";

// The extension-reload orphan scenario: when the extension is reloaded or
// auto-updated, content scripts already injected into open FACEIT tabs keep
// running with a dead chrome.runtime binding. Every chrome.* call then throws
// "Extension context invalidated.", which used to surface as an uncaught
// promise rejection in the chrome://extensions error panel. The hardened
// messaging wrapper must resolve quietly with a typed error and fire a
// ONE-TIME module-level onContextInvalidated notification, and the content
// entry points must tear their mounted UI down on that notification.

type Messaging = typeof import("../../src/shared/messaging");

// tsconfig types are ["chrome", "vite/client"], no node globals. Declare the
// slice of `process` we need to observe unhandled rejections in-band.
declare const process: {
  on(event: "unhandledRejection", listener: (reason: unknown) => void): void;
  off(event: "unhandledRejection", listener: (reason: unknown) => void): void;
};

type ChromeMock = {
  runtime?: Record<string, unknown>;
  storage?: Record<string, unknown>;
};

function setChrome(mock: ChromeMock): void {
  (globalThis as unknown as { chrome: unknown }).chrome = mock;
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

// In-band proof that nothing leaks as an unhandled rejection (vitest would
// also fail the run on one, but this pins the property explicitly).
let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
});

async function freshMessaging(): Promise<Messaging> {
  vi.resetModules();
  return import("../../src/shared/messaging");
}

async function expectNoUnhandledRejections(): Promise<void> {
  await tick();
  await tick();
  expect(unhandled).toHaveLength(0);
}

describe("sendMessage — hardened against a dead extension context", () => {
  it("resolves with the typed error when runtime.id is gone (pre-send probe)", async () => {
    const m = await freshMessaging();
    const rawSend = vi.fn();
    setChrome({ runtime: { sendMessage: rawSend } }); // orphaned: no id
    const res = await m.sendMessage({ kind: "track", name: "x" });
    expect(res).toEqual({ ok: false, error: m.CONTEXT_INVALIDATED_ERROR });
    expect(rawSend).not.toHaveBeenCalled(); // never touch a dead binding
    expect(m.isContextInvalidated()).toBe(true);
    await expectNoUnhandledRejections();
  });

  it("catches the SYNCHRONOUS 'Extension context invalidated.' throw", async () => {
    const m = await freshMessaging();
    setChrome({
      runtime: {
        id: "test-extension",
        sendMessage: () => {
          throw new Error("Extension context invalidated.");
        },
      },
    });
    const res = await m.sendMessage({ kind: "track", name: "x" });
    expect(res).toEqual({ ok: false, error: m.CONTEXT_INVALIDATED_ERROR });
    expect(m.isContextInvalidated()).toBe(true);
    await expectNoUnhandledRejections();
  });

  it("catches the REJECTED-promise 'Extension context invalidated.' style", async () => {
    const m = await freshMessaging();
    setChrome({
      runtime: {
        id: "test-extension",
        sendMessage: async () => {
          throw new Error("Extension context invalidated.");
        },
      },
    });
    const res = await m.sendMessage({ kind: "track", name: "x" });
    expect(res).toEqual({ ok: false, error: m.CONTEXT_INVALIDATED_ERROR });
    await expectNoUnhandledRejections();
  });

  it("fire-and-forget `void sendMessage(...)` leaves no unhandled rejection", async () => {
    const m = await freshMessaging();
    setChrome({
      runtime: {
        id: "test-extension",
        sendMessage: async () => {
          throw new Error("Extension context invalidated.");
        },
      },
    });
    // The exact pattern of the call sites that used to scare users after every
    // extension reload/update (rail-launcher online poll, track()).
    void m.sendMessage({ kind: "get_online" });
    await expectNoUnhandledRejections();
  });

  it("fires onContextInvalidated exactly once; late registration runs immediately", async () => {
    const m = await freshMessaging();
    setChrome({ runtime: {} }); // orphaned
    const teardown = vi.fn();
    m.onContextInvalidated(teardown);
    await m.sendMessage({ kind: "track", name: "a" });
    await m.sendMessage({ kind: "track", name: "b" }); // second failure, no re-fire
    expect(teardown).toHaveBeenCalledTimes(1);

    const late = vi.fn();
    m.onContextInvalidated(late); // registered after the fact → runs now
    expect(late).toHaveBeenCalledTimes(1);
    await expectNoUnhandledRejections();
  });

  it("treats 'message port closed' / 'receiving end does not exist' as transient — quiet result, NO teardown", async () => {
    const transient = [
      "The message port closed before a response was received.",
      "Could not establish connection. Receiving end does not exist.",
    ];
    for (const message of transient) {
      const m = await freshMessaging();
      setChrome({
        runtime: {
          id: "test-extension",
          sendMessage: async () => {
            throw new Error(message);
          },
        },
      });
      const teardown = vi.fn();
      m.onContextInvalidated(teardown);
      const res = await m.sendMessage({ kind: "track", name: "x" });
      expect(res).toEqual({ ok: false, error: message });
      expect(teardown).not.toHaveBeenCalled();
      expect(m.isContextInvalidated()).toBe(false);
    }
    await expectNoUnhandledRejections();
  });

  it("normal messaging still works while the context is alive", async () => {
    const m = await freshMessaging();
    setChrome({
      runtime: {
        id: "test-extension",
        sendMessage: async () => ({ ok: true, data: { online: 7, today: 21 } }),
      },
    });
    const teardown = vi.fn();
    m.onContextInvalidated(teardown);
    const res = await m.sendMessage<{ online: number; today: number }>({ kind: "get_online" });
    expect(res).toEqual({ ok: true, data: { online: 7, today: 21 } });
    expect(teardown).not.toHaveBeenCalled();
    expect(m.isContextInvalidated()).toBe(false);
  });
});

describe("enabled-gate — invalidation is a terminal OFF", () => {
  type ChangeListener = (
    changes: Record<string, { newValue?: unknown }>,
    area: string,
  ) => void;

  let changeListeners: ChangeListener[] = [];
  let storageGet: ReturnType<typeof vi.fn>;

  function setupAliveChrome(): void {
    changeListeners = [];
    storageGet = vi.fn(async () => ({}));
    setChrome({
      runtime: { id: "test-extension" },
      storage: {
        local: { get: (key: string) => storageGet(key) },
        onChanged: {
          addListener: (l: ChangeListener) => {
            changeListeners.push(l);
          },
        },
      },
    });
  }

  function fireChange(newValue: unknown): void {
    for (const l of changeListeners) l({ [SETTINGS_STORAGE_KEY]: { newValue } }, "local");
  }

  it("the first failed call tears mounted UI down and the gate never restarts", async () => {
    setupAliveChrome();
    const m = await freshMessaging();
    const { gateContentScript } = await import("../../src/content/shared/enabled-gate");

    // start() mounts a real node, the moral equivalent of the rail chip or
    // the room inline strips; stop() must remove it.
    const start = vi.fn(() => {
      const el = document.createElement("div");
      el.id = "prefire-test-ui";
      document.body.appendChild(el);
    });
    const stop = vi.fn(() => {
      document.getElementById("prefire-test-ui")?.remove();
    });
    const gate = gateContentScript({ start, stop });
    await tick();
    expect(start).toHaveBeenCalledTimes(1);
    expect(document.getElementById("prefire-test-ui")).not.toBeNull();

    // Extension reloaded: the binding dies, the next poll/click fails…
    (globalThis as unknown as { chrome: { runtime: { id?: string } } }).chrome.runtime.id =
      undefined;
    await m.sendMessage({ kind: "get_online" });

    // …and the UI is gone, quietly.
    expect(stop).toHaveBeenCalledTimes(1);
    expect(document.getElementById("prefire-test-ui")).toBeNull();
    expect(gate.isRunning()).toBe(false);

    // A dead gate must ignore any further enable signals.
    fireChange({ extensionEnabled: true });
    expect(start).toHaveBeenCalledTimes(1);
    expect(gate.isRunning()).toBe(false);
    await expectNoUnhandledRejections();
  });

  it("an initial storage read that dies with 'Extension context invalidated' never starts the UI", async () => {
    setupAliveChrome();
    storageGet.mockRejectedValue(new Error("Extension context invalidated."));
    const m = await freshMessaging();
    const { gateContentScript } = await import("../../src/content/shared/enabled-gate");
    const observer = vi.fn();
    m.onContextInvalidated(observer);

    const start = vi.fn();
    const stop = vi.fn();
    const gate = gateContentScript({ start, stop });
    await tick();
    expect(start).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled(); // nothing was mounted, nothing to stop
    expect(gate.isRunning()).toBe(false);
    expect(observer).toHaveBeenCalledTimes(1); // the one-time notification fired
    await expectNoUnhandledRejections();
  });
});

// ─── Room entry point: concrete mounted UI is removed on invalidation ───

const captured: {
  watcher: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> } | null;
  inlineHandles: Array<{ destroy: ReturnType<typeof vi.fn> }>;
  replayPanels: Array<{ destroy: ReturnType<typeof vi.fn> }>;
} = { watcher: null, inlineHandles: [], replayPanels: [] };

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
  mountRoomOverlay: vi.fn(() => new Promise(() => {})),
}));

vi.mock("../../src/content/room/room-inline-layer", () => ({
  mountRoomInlineLayer: vi.fn(() => {
    const handle = { refresh: vi.fn(), destroy: vi.fn() };
    captured.inlineHandles.push(handle);
    return handle;
  }),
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

const autoAcceptWatchers: Array<{
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}> = [];

vi.mock("../../src/content/auto-accept/watcher", () => ({
  AutoAcceptWatcher: class {
    start = vi.fn();
    stop = vi.fn();
    isRunning = false;
    suppressFor = vi.fn();
    tryAccept = vi.fn(() => false);
    constructor() {
      autoAcceptWatchers.push(this);
    }
  },
}));

vi.mock("../../src/content/auto-accept/ready-check", () => ({
  findReadyCheck: vi.fn(() => null),
  markHandled: vi.fn(),
}));

vi.mock("../../src/content/auto-accept/prompt", () => ({
  showAcceptPrompt: vi.fn(),
}));

describe("content entry points — orphaned scripts tear their UI down", () => {
  type ChangeListener = (
    changes: Record<string, { newValue?: unknown }>,
    area: string,
  ) => void;

  let changeListeners: ChangeListener[] = [];

  function setupAliveChrome(): void {
    changeListeners = [];
    setChrome({
      runtime: {
        id: "test-extension",
        onMessage: { addListener: vi.fn() },
        sendMessage: vi.fn(async () => ({
          ok: true,
          data: { extensionEnabled: true, autoAcceptMatch: true },
        })),
      },
      storage: {
        local: { get: vi.fn(async () => ({})) },
        onChanged: {
          addListener: (l: ChangeListener) => {
            changeListeners.push(l);
          },
        },
      },
    });
  }

  function orphanContext(): void {
    (globalThis as unknown as { chrome: { runtime: { id?: string } } }).chrome.runtime.id =
      undefined;
  }

  beforeEach(() => {
    captured.watcher = null;
    captured.inlineHandles.length = 0;
    captured.replayPanels.length = 0;
    autoAcceptWatchers.length = 0;
    setupAliveChrome();
  });

  it("room: the first failed call removes the inline layer + replay panel and stops the watcher", async () => {
    vi.resetModules();
    const m: Messaging = await import("../../src/shared/messaging");
    await import("../../src/content/room/index");
    await tick(); // initial enabled-read lands → room UI mounts
    expect(captured.inlineHandles).toHaveLength(1);
    expect(captured.replayPanels).toHaveLength(1);
    expect(captured.watcher!.start).toHaveBeenCalledTimes(1);

    orphanContext();
    // Any shared-module send fails first, e.g. the launcher's online poll.
    await m.sendMessage({ kind: "get_online" });

    expect(captured.watcher!.stop).toHaveBeenCalledTimes(1);
    expect(captured.inlineHandles[0].destroy).toHaveBeenCalledTimes(1);
    expect(captured.replayPanels[0].destroy).toHaveBeenCalledTimes(1);

    // Dead for good: an enable signal must not remount anything.
    for (const l of changeListeners) {
      l({ [SETTINGS_STORAGE_KEY]: { newValue: { extensionEnabled: true } } }, "local");
    }
    expect(captured.inlineHandles).toHaveLength(1);
    await expectNoUnhandledRejections();
  });

  it("auto-accept: invalidation stops the zombie watcher and the defaults fallback cannot re-arm it", async () => {
    vi.resetModules();
    const m: Messaging = await import("../../src/shared/messaging");
    await import("../../src/content/auto-accept/index");
    await tick(); // settings land (enabled + auto-accept on) → watcher armed
    expect(autoAcceptWatchers).toHaveLength(1);
    expect(autoAcceptWatchers[0].start).toHaveBeenCalledTimes(1);

    orphanContext();
    await m.sendMessage({ kind: "track", name: "x" });
    expect(autoAcceptWatchers[0].stop).toHaveBeenCalledTimes(1);

    // A late settings change → loadAndApply → typed invalidation error → the
    // defaults fallback ("on") must NOT restart the watcher.
    for (const l of changeListeners) {
      l({ [SETTINGS_STORAGE_KEY]: { newValue: { extensionEnabled: true } } }, "local");
    }
    await tick();
    expect(autoAcceptWatchers[0].start).toHaveBeenCalledTimes(1);
    await expectNoUnhandledRejections();
  });
});
