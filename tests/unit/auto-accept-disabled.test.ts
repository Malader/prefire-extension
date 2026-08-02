import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_STORAGE_KEY } from "../../src/shared/constants";

// Master kill-switch on the auto-accept entry point: `extensionEnabled`
// overrides `autoAcceptMatch`, while the extension is off the ready-check
// watcher must not run, and both flags flip live via chrome.storage.onChanged.

const watcherInstances: Array<{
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
      watcherInstances.push(this);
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

type ChangeListener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string,
) => void;

let changeListeners: ChangeListener[] = [];
let settings: { extensionEnabled: boolean; autoAcceptMatch: boolean };

function fireSettingsChange(): void {
  for (const l of changeListeners) {
    l({ [SETTINGS_STORAGE_KEY]: { newValue: { ...settings } } }, "local");
  }
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

describe("auto-accept content script — master kill-switch", () => {
  beforeEach(async () => {
    watcherInstances.length = 0;
    changeListeners = [];
    settings = { extensionEnabled: false, autoAcceptMatch: true };
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        // Live context (an orphaned script has no runtime.id).
        id: "test-extension",
        // get_settings stays served by the background even while disabled.
        sendMessage: vi.fn(async () => ({ ok: true, data: { ...settings } })),
      },
      storage: {
        onChanged: {
          addListener: (l: ChangeListener) => {
            changeListeners.push(l);
          },
        },
      },
    };
    vi.resetModules();
    await import("../../src/content/auto-accept/index");
    await tick();
  });

  afterEach(() => {
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("does not arm the watcher while the extension is disabled, even with auto-accept ON", () => {
    expect(watcherInstances.every((w) => !w.start.mock.calls.length)).toBe(true);
  });

  it("arms on live enable and disarms again on live disable — no reload", async () => {
    settings.extensionEnabled = true;
    fireSettingsChange();
    await tick();
    expect(watcherInstances).toHaveLength(1);
    expect(watcherInstances[0].start).toHaveBeenCalledTimes(1);

    settings.extensionEnabled = false;
    fireSettingsChange();
    await tick();
    expect(watcherInstances[0].stop).toHaveBeenCalledTimes(1);
  });
});
