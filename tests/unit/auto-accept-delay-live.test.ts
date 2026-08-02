import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_ACCEPT_CANCEL_SYNC_KEY,
  SETTINGS_STORAGE_KEY,
} from "../../src/shared/constants";

// End-to-end behaviour of the auto-accept content script with the configurable
// delay: real watcher + real detection + real countdown popup, mocked chrome.
// The delay is read at ready-check DETECTION time (slider changes apply to the
// next match), and a pending delayed accept is cancelled live when the
// auto-accept feature or the master kill-switch flips off mid-wait.

const HOST_ID = "prefire-autoaccept-prompt";

type ChangeListener = (
  changes: Record<string, { newValue?: unknown }>,
  area: string,
) => void;

let changeListeners: ChangeListener[] = [];
let localSet: ReturnType<typeof vi.fn>;
/** Stamp served by the storage.local.get mock, a cancel from a PAST script
 * life (another window pressed Cancel before this copy was injected). */
let storedCancelStamp: number | undefined;
let settings: {
  extensionEnabled: boolean;
  autoAcceptMatch: boolean;
  autoAcceptDelaySeconds: number;
};

function fireSettingsChange(): void {
  for (const l of changeListeners) {
    l({ [SETTINGS_STORAGE_KEY]: { newValue: { ...settings } } }, "local");
  }
}

/** Simulate the cancel broadcast arriving from ANOTHER FACEIT tab/window. */
function fireCancelBroadcast(): void {
  for (const l of changeListeners) {
    l({ [AUTO_ACCEPT_CANCEL_SYNC_KEY]: { newValue: 1234 } }, "local");
  }
}

function mountReadyDialog(): { dialog: HTMLElement; clicks: ReturnType<typeof vi.fn> } {
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.innerHTML = `<h2>Match ready</h2><button type="button">Accept</button>`;
  document.body.appendChild(dialog);
  const clicks = vi.fn();
  dialog.querySelector("button")!.addEventListener("click", clicks);
  return { dialog, clicks };
}

/** Flush microtasks (settings round-trips) without advancing the clock. */
async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function boot(): Promise<void> {
  vi.resetModules();
  await import("../../src/content/auto-accept/index");
  await flush(); // get_settings lands → watcher armed
}

/** Wait until the watcher scan picks the mounted dialog up (≤1 interval). */
async function detected(): Promise<void> {
  await flush();
  if (!document.getElementById(HOST_ID)) await vi.advanceTimersByTimeAsync(500);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "info").mockImplementation(() => {});
  changeListeners = [];
  storedCancelStamp = undefined;
  settings = { extensionEnabled: true, autoAcceptMatch: true, autoAcceptDelaySeconds: 5 };
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      // Live context (an orphaned script has no runtime.id).
      id: "test-extension",
      sendMessage: vi.fn(async () => ({ ok: true, data: { ...settings } })),
    },
    storage: {
      local: {
        // The user-cancel broadcast writes here; nothing echoes it back, the
        // fireCancelBroadcast helper plays the receiving side explicitly.
        set: (localSet = vi.fn(async () => {})),
        // The boot-time carry-over reads the stamp of a cancel that predates
        // this copy of the script.
        get: vi.fn(async () =>
          storedCancelStamp === undefined
            ? {}
            : { [AUTO_ACCEPT_CANCEL_SYNC_KEY]: storedCancelStamp },
        ),
      },
      onChanged: {
        addListener: (l: ChangeListener) => {
          changeListeners.push(l);
        },
      },
    },
  };
});

afterEach(async () => {
  // Tear the live watcher down so its interval does not leak into other tests.
  settings.extensionEnabled = false;
  fireSettingsChange();
  await flush();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
  document.body.innerHTML = "";
});

describe("auto-accept content script — delay before accepting", () => {
  it("shows the countdown popup and clicks only after the configured delay", async () => {
    await boot();
    const { clicks } = mountReadyDialog();
    await detected();

    expect(document.getElementById(HOST_ID)).not.toBeNull();
    expect(clicks).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(4000); // < 5s since detection
    expect(clicks).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(2000); // past the 5s countdown
    expect(clicks.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("delay 0 clicks immediately, without the countdown popup", async () => {
    settings.autoAcceptDelaySeconds = 0;
    await boot();
    const { clicks } = mountReadyDialog();
    await flush();
    if (!clicks.mock.calls.length) await vi.advanceTimersByTimeAsync(500);

    expect(clicks.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(document.getElementById(HOST_ID)).toBeNull();
  });

  it("turning auto-accept OFF mid-wait cancels the pending click (live, no reload)", async () => {
    await boot();
    const { clicks } = mountReadyDialog();
    await detected();
    expect(document.getElementById(HOST_ID)).not.toBeNull();

    settings.autoAcceptMatch = false;
    fireSettingsChange();
    await flush();

    expect(document.getElementById(HOST_ID)).toBeNull(); // popup dismissed
    await vi.advanceTimersByTimeAsync(20000);
    expect(clicks).not.toHaveBeenCalled();
  });

  it("master kill-switch OFF mid-wait cancels the pending click too", async () => {
    await boot();
    const { clicks } = mountReadyDialog();
    await detected();

    settings.extensionEnabled = false;
    fireSettingsChange();
    await flush();

    expect(document.getElementById(HOST_ID)).toBeNull();
    await vi.advanceTimersByTimeAsync(20000);
    expect(clicks).not.toHaveBeenCalled();
  });

  it("pressing Cancel broadcasts the cancel to the other FACEIT windows", async () => {
    await boot();
    const { clicks } = mountReadyDialog();
    await detected();

    document
      .getElementById(HOST_ID)!
      .shadowRoot!.querySelector<HTMLButtonElement>(".pf-cancel")!
      .click();
    await flush();

    // The broadcast is a fresh timestamp under the sync key, every other
    // window's storage.onChanged listener kills its own countdown off it.
    expect(localSet).toHaveBeenCalledWith(
      expect.objectContaining({ [AUTO_ACCEPT_CANCEL_SYNC_KEY]: expect.any(Number) }),
    );
    await vi.advanceTimersByTimeAsync(20000);
    expect(clicks).not.toHaveBeenCalled();
  });

  it("a cancel broadcast from another window kills the pending countdown here", async () => {
    await boot();
    const { clicks } = mountReadyDialog();
    await detected();
    expect(document.getElementById(HOST_ID)).not.toBeNull();

    fireCancelBroadcast(); // Cancel pressed in the other window
    await flush();

    expect(document.getElementById(HOST_ID)).toBeNull(); // popup dismissed
    await vi.advanceTimersByTimeAsync(20000);
    expect(clicks).not.toHaveBeenCalled(); // and the accept never fires
  });

  it("a freshly injected copy honours a recent cancel found in storage at boot", async () => {
    // Cancel was pressed in another window 5s ago, THEN this copy got
    // injected (window reloaded / new tab / re-created matchmaking iframe).
    // onChanged never replays past writes, so without the boot-time read this
    // copy would count down and accept the cancelled match.
    storedCancelStamp = Date.now() - 5000;
    await boot();
    const { clicks } = mountReadyDialog();

    await vi.advanceTimersByTimeAsync(20000); // ready-check would be long over
    expect(document.getElementById(HOST_ID)).toBeNull();
    expect(clicks).not.toHaveBeenCalled();
  });

  it("a STALE stored cancel does not suppress a fresh match at boot", async () => {
    storedCancelStamp = Date.now() - 60000; // long before this ready-check
    await boot();
    const { clicks } = mountReadyDialog();
    await detected();

    expect(document.getElementById(HOST_ID)).not.toBeNull(); // countdown runs
    await vi.advanceTimersByTimeAsync(6000); // past the 5s countdown
    expect(clicks.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("stamps a not-yet-detected ready-check on broadcast — no countdown even after suppression lapses", async () => {
    await boot();
    const { clicks } = mountReadyDialog();
    // The cancel lands BEFORE this window's watcher scanned the fresh dialog
    // (no flush in between): the dialog is visible but not stamped yet. The
    // broadcast handler must stamp it, or it would start a countdown the
    // moment the suppression window lapses, and accept a cancelled match.
    fireCancelBroadcast();
    await flush();
    expect(document.getElementById(HOST_ID)).toBeNull();

    await vi.advanceTimersByTimeAsync(31000); // past CANCEL_SUPPRESS_MS
    expect(document.getElementById(HOST_ID)).toBeNull();
    expect(clicks).not.toHaveBeenCalled();
  });

  it("after a broadcast cancel a re-rendered ready-check does not re-prompt", async () => {
    await boot();
    const { dialog, clicks } = mountReadyDialog();
    await detected();

    fireCancelBroadcast();
    await flush();

    // FACEIT re-renders the ready-check as a FRESH container while the
    // cancel-suppression window is active, it must not start a new countdown.
    dialog.remove();
    const second = mountReadyDialog();
    await vi.advanceTimersByTimeAsync(1000);
    expect(document.getElementById(HOST_ID)).toBeNull();
    expect(clicks).not.toHaveBeenCalled();
    expect(second.clicks).not.toHaveBeenCalled();
  });

  it("reads the CURRENT delay at detection time — slider changes apply to the next match", async () => {
    await boot(); // booted with 5s
    settings.autoAcceptDelaySeconds = 2;
    fireSettingsChange(); // user drags the slider before the match pops
    await flush();

    const { clicks } = mountReadyDialog();
    await detected();

    await vi.advanceTimersByTimeAsync(1000); // < 2s
    expect(clicks).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000); // past the 2s countdown
    expect(clicks.mock.calls.length).toBeGreaterThanOrEqual(1);
  });
});
