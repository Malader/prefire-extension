import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";
import { gateContentScript } from "../../src/content/shared/enabled-gate";

// The master kill-switch gate every content-script entry point boots through:
// read `extensionEnabled` BEFORE mounting anything, then start/stop live on
// chrome.storage.onChanged, no page reload in either direction.

type ChangeListener = (
  changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
  area: string,
) => void;

let changeListeners: ChangeListener[] = [];
let storageGet: ReturnType<typeof vi.fn>;

function setupChrome(): void {
  storageGet = vi.fn(async () => ({}));
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: (key: string) => storageGet(key),
      },
      onChanged: {
        addListener: (l: ChangeListener) => {
          changeListeners.push(l);
        },
      },
    },
  };
}

function fireChange(newValue: unknown, area = "local"): void {
  for (const l of changeListeners) {
    l({ [SETTINGS_STORAGE_KEY]: { newValue } }, area);
  }
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

describe("gateContentScript — master kill-switch gate", () => {
  beforeEach(() => {
    changeListeners = [];
    setupChrome();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("starts once after reading an empty store (default = enabled)", async () => {
    const start = vi.fn();
    const stop = vi.fn();
    const gate = gateContentScript({ start, stop });
    expect(start).not.toHaveBeenCalled(); // nothing before the read lands
    await tick();
    expect(start).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    expect(gate.isRunning()).toBe(true);
  });

  it("never starts when the stored blob says extensionEnabled:false", async () => {
    storageGet.mockResolvedValue({
      [SETTINGS_STORAGE_KEY]: { extensionEnabled: false },
    });
    const start = vi.fn();
    const stop = vi.fn();
    const gate = gateContentScript({ start, stop });
    await tick();
    expect(start).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    expect(gate.isRunning()).toBe(false);
  });

  it("tears down on a live OFF and boots again on a live ON — no reload", async () => {
    const start = vi.fn();
    const stop = vi.fn();
    const gate = gateContentScript({ start, stop });
    await tick();
    expect(start).toHaveBeenCalledTimes(1);

    fireChange({ extensionEnabled: false });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(gate.isRunning()).toBe(false);

    fireChange({ extensionEnabled: true });
    expect(start).toHaveBeenCalledTimes(2);
    expect(gate.isRunning()).toBe(true);
  });

  it("ignores changes in other storage areas and repeated same-value changes", async () => {
    const start = vi.fn();
    const stop = vi.fn();
    gateContentScript({ start, stop });
    await tick();

    fireChange({ extensionEnabled: false }, "sync"); // wrong area
    expect(stop).not.toHaveBeenCalled();

    fireChange({ extensionEnabled: true }); // already running
    expect(start).toHaveBeenCalledTimes(1);

    fireChange({ extensionEnabled: false });
    fireChange({ extensionEnabled: false }); // already stopped
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("a live OFF racing the slow initial read wins — no flash of mounted UI", async () => {
    let resolveGet: (v: Record<string, unknown>) => void = () => {};
    storageGet.mockReturnValue(
      new Promise<Record<string, unknown>>((r) => {
        resolveGet = r;
      }),
    );
    const start = vi.fn();
    const stop = vi.fn();
    gateContentScript({ start, stop });

    fireChange({ extensionEnabled: false }); // user flips OFF mid-read
    resolveGet({}); // stale snapshot says "enabled"
    await tick();
    expect(start).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  it("falls back to enabled when storage is unreadable", async () => {
    storageGet.mockRejectedValue(new Error("storage unavailable"));
    const start = vi.fn();
    gateContentScript({ start, stop: vi.fn() });
    await tick();
    expect(start).toHaveBeenCalledTimes(1);
  });
});

// Per-feature enable switches (profileOverlayEnabled / roomScoutEnabled) ride
// the same gate: the entry point runs only while BOTH the master kill-switch
// AND its own feature key are on. A missing feature key means enabled, blobs
// predating the setting keep today's behaviour.
describe("gateContentScript — feature-key gate", () => {
  beforeEach(() => {
    changeListeners = [];
    setupChrome();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("never starts when the feature key is false even though the master switch is on", async () => {
    storageGet.mockResolvedValue({
      [SETTINGS_STORAGE_KEY]: { extensionEnabled: true, profileOverlayEnabled: false },
    });
    const start = vi.fn();
    const stop = vi.fn();
    const gate = gateContentScript({ start, stop }, { featureKey: "profileOverlayEnabled" });
    await tick();
    expect(start).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
    expect(gate.isRunning()).toBe(false);
  });

  it("starts when the stored blob predates the feature key (default = enabled)", async () => {
    storageGet.mockResolvedValue({
      [SETTINGS_STORAGE_KEY]: { extensionEnabled: true },
    });
    const start = vi.fn();
    const gate = gateContentScript({ start, stop: vi.fn() }, { featureKey: "roomScoutEnabled" });
    await tick();
    expect(start).toHaveBeenCalledTimes(1);
    expect(gate.isRunning()).toBe(true);
  });

  it("live feature OFF tears down and live feature ON boots again — no reload", async () => {
    const start = vi.fn();
    const stop = vi.fn();
    const gate = gateContentScript({ start, stop }, { featureKey: "profileOverlayEnabled" });
    await tick();
    expect(start).toHaveBeenCalledTimes(1);

    fireChange({ extensionEnabled: true, profileOverlayEnabled: false });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(gate.isRunning()).toBe(false);

    fireChange({ extensionEnabled: true, profileOverlayEnabled: true });
    expect(start).toHaveBeenCalledTimes(2);
    expect(gate.isRunning()).toBe(true);
  });

  it("master kill-switch OFF still wins over an enabled feature key", async () => {
    const start = vi.fn();
    const stop = vi.fn();
    gateContentScript({ start, stop }, { featureKey: "roomScoutEnabled" });
    await tick();
    expect(start).toHaveBeenCalledTimes(1);

    fireChange({ extensionEnabled: false, roomScoutEnabled: true });
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("a gate WITHOUT a feature key ignores feature-key changes (master only)", async () => {
    const start = vi.fn();
    const stop = vi.fn();
    gateContentScript({ start, stop });
    await tick();
    fireChange({ extensionEnabled: true, profileOverlayEnabled: false });
    expect(stop).not.toHaveBeenCalled();
  });
});
