/**
 * Auto-accept content script entry. Runs site-wide on faceit.com: reads the
 * extension settings, runs the match-ready watcher while `autoAcceptMatch` is
 * on, and flips it on and off live when the user toggles the setting, with no
 * reload. The master switch (`extensionEnabled`) overrides the feature toggle:
 * while the extension is disabled the watcher never runs.
 *
 * When a match is found the extension does NOT click straight away. It shows a
 * countdown popup with a Cancel button and accepts only if the countdown is not
 * cancelled. The countdown length is the `autoAcceptDelaySeconds` setting, where
 * 0 means accept immediately with no popup; it is read when the ready-check is
 * DETECTED, so a change applies from the next match on. Detection does not
 * depend on FACEIT's CSS classes (see ready-check.ts), so it survives redesigns.
 */

import {
  AUTO_ACCEPT_CANCEL_SYNC_KEY,
  AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
  SETTINGS_STORAGE_KEY,
} from "../../shared/constants";
import {
  CONTEXT_INVALIDATED_ERROR,
  ensureContextAlive,
  onContextInvalidated,
  sendMessage,
} from "../../shared/messaging";
import type { ExtensionSettings } from "../../shared/messaging";
import { resolveLanguage, setLanguage } from "../../shared/i18n";
import { AutoAcceptWatcher } from "./watcher";
import { findReadyCheck, markHandled } from "./ready-check";
import { scheduleDelayedAccept } from "./delayed-accept";
import type { DelayedAcceptHandle } from "./delayed-accept";

/**
 * After a cancel, ignore ready-checks for this long. Must OUTLIVE the longest
 * FACEIT ready-check (~20s): a cancel arriving from another window may land
 * before this copy stamped the container as handled, and once the suppression
 * lapses a still-visible (or re-rendered) dialog would start a fresh countdown
 *, accepting a match the user explicitly cancelled.
 */
const CANCEL_SUPPRESS_MS = 30000;

const DEFAULTS: Pick<
  ExtensionSettings,
  "autoAcceptMatch" | "extensionEnabled" | "autoAcceptDelaySeconds"
> = {
  autoAcceptMatch: true,
  extensionEnabled: true,
  autoAcceptDelaySeconds: AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
};

let watcher: AutoAcceptWatcher | null = null;
/** Current delay, kept fresh by apply(); read when a ready-check is detected. */
let delaySeconds: number = AUTO_ACCEPT_DELAY_DEFAULT_SECONDS;
/** The in-flight delayed accept, if a countdown is currently running. */
let pending: DelayedAcceptHandle | null = null;

function ensureWatcher(): AutoAcceptWatcher {
  if (!watcher) {
    watcher = new AutoAcceptWatcher({
      debug: true,
      onReadyCheck: (accept, info) => {
        // Orphaned script (extension reloaded under this tab): never prompt or
        // click, the freshly injected copy owns the ready-check now. The probe
        // also fires the module-wide teardown that stops this zombie watcher.
        if (!ensureContextAlive()) return;
        // A fresh ready-check supersedes any stale pending accept (its own
        // watchdog would notice the old popup is gone, be explicit instead).
        pending?.cancel("superseded by a new ready-check");
        // The delay is read HERE (detection time): slider changes apply to
        // the next match, a countdown already running keeps its length.
        pending = scheduleDelayedAccept({
          seconds: delaySeconds,
          readyCheck: info,
          onAccept: accept,
          onUserCancel: () => {
            watcher?.suppressFor(CANCEL_SUPPRESS_MS);
            broadcastUserCancel();
          },
          debug: true,
        });
      },
    });
  }
  return watcher;
}

function apply(next: typeof DEFAULTS): void {
  delaySeconds = next.autoAcceptDelaySeconds;
  // The master kill-switch (extensionEnabled) trumps the feature toggle: while
  // the whole extension is off, the watcher must not run regardless of the
  // auto-accept setting. Both flags flip live via the storage listener below.
  if (next.extensionEnabled && next.autoAcceptMatch) {
    ensureWatcher().start();
  } else {
    watcher?.stop();
    // A countdown still running must die with the toggle: the user (or the
    // kill-switch) said "stop" mid-wait, never click after that.
    pending?.cancel("auto-accept disabled");
    pending = null;
  }
}

async function loadAndApply(): Promise<void> {
  try {
    const res = await sendMessage<ExtensionSettings>({ kind: "get_settings" });
    // Dead context: the module-wide teardown (below) has already stopped the
    // watcher, the defaults fallback must not arm it again.
    if (!res.ok && res.error === CONTEXT_INVALIDATED_ERROR) return;
    // Keep the countdown popup in the user's language. Applied at boot and on
    // every settings change, so the popup is already localised by the time a
    // match is found. An undefined language means auto-detect from the browser.
    if (res.ok) setLanguage(resolveLanguage(res.data.language));
    // Auto-accept never needs the backend, it only reads the on/off toggles
    // from local storage (get_settings stays served even while the extension is
    // disabled). If the round-trip fails, fall back to defaults (on) so a found
    // match is still handled.
    apply(
      res.ok
        ? {
            autoAcceptMatch: res.data.autoAcceptMatch,
            extensionEnabled: res.data.extensionEnabled,
            // The background normalizes the delay; the typeof guard only
            // covers a blob written by an older extension version.
            autoAcceptDelaySeconds:
              typeof res.data.autoAcceptDelaySeconds === "number"
                ? res.data.autoAcceptDelaySeconds
                : AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
          }
        : { ...DEFAULTS },
    );
  } catch {
    apply({ ...DEFAULTS });
  }
}

/**
 * A cancel that happened BEFORE this copy of the script existed: the broadcast
 * below is event-based (`onChanged` never replays past writes), so a copy
 * injected after the cancel, window reloaded, new FACEIT tab, the SPA
 * re-created the matchmaking iframe, would boot unsuppressed, find the
 * still-live ready-check and accept the match the user just cancelled. Read
 * the stored stamp and carry the REMAINDER of the suppression window over.
 * Runs before the watcher is armed (see the boot sequence below), so the
 * first scan can't race the read.
 */
async function applyStoredCancelSuppression(): Promise<void> {
  try {
    const got = await chrome.storage.local.get(AUTO_ACCEPT_CANCEL_SYNC_KEY);
    const stamp = (got as Record<string, unknown>)[AUTO_ACCEPT_CANCEL_SYNC_KEY];
    if (typeof stamp !== "number") return;
    const remaining = stamp + CANCEL_SUPPRESS_MS - Date.now();
    // Stale stamp (also any leftover from a previous browser session with a
    // skewed-looking future value): nothing to suppress.
    if (remaining <= 0 || remaining > CANCEL_SUPPRESS_MS) return;
    ensureWatcher().suppressFor(remaining);
  } catch {
    /* storage unreadable / dead context, boot without the carry-over */
  }
}

void (async () => {
  await applyStoredCancelSuppression();
  await loadAndApply();
})();

// Orphaned script (extension reloaded/updated): stop the watcher for good,
// its MutationObserver + interval would otherwise keep scanning as a zombie
// next to the freshly injected copy.
onContextInvalidated(() => {
  watcher?.stop();
  // A countdown mid-flight dies with the context too: an orphaned script must
  // never click, and its popup must not linger next to the fresh copy's one.
  pending?.cancel("extension context invalidated");
  pending = null;
});

/**
 * Tell every other copy of this script (other FACEIT tabs/windows, other
 * frames) that the user cancelled the pending accept. Each FACEIT window runs
 * its own countdown for the same ready-check, without a broadcast, cancelling
 * in one window still lets another window's countdown click "Accept". The
 * fresh `Date.now()` value makes `chrome.storage.onChanged` fire everywhere.
 */
function broadcastUserCancel(): void {
  try {
    void chrome.storage.local
      .set({ [AUTO_ACCEPT_CANCEL_SYNC_KEY]: Date.now() })
      .catch(() => {
        /* context died mid-write, the local cancel already happened */
      });
  } catch {
    /* dead context, same: local cancel is done, nothing to broadcast */
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[SETTINGS_STORAGE_KEY]) void loadAndApply();
  if (changes[AUTO_ACCEPT_CANCEL_SYNC_KEY]) {
    // Cancel was pressed in some FACEIT window, possibly this one (the write
    // echoes back, where cancel() is a settled no-op): kill this window's
    // countdown and ignore re-renders of this ready-check, exactly as a local
    // cancel would.
    watcher?.suppressFor(CANCEL_SUPPRESS_MS);
    pending?.cancel("cancelled in another window");
    pending = null;
    // The cancelled ready-check may still be visible here WITHOUT being
    // stamped yet (this copy hadn't detected it when the cancel landed),
    // stamp it now so it can never re-prompt once the suppression lapses.
    try {
      const current = findReadyCheck();
      if (current) markHandled(current.container);
    } catch {
      /* scan failure, the suppression window still covers us */
    }
  }
});

// Diagnosis handle: `__prefireAutoAccept.find()` shows what the detector sees,
// `.scan()` forces a pass. Helps verify on the live site.
(window as unknown as { __prefireAutoAccept?: unknown }).__prefireAutoAccept = {
  find: () => findReadyCheck(),
  scan: () => watcher?.tryAccept() ?? false,
  get running() {
    return watcher?.isRunning ?? false;
  },
};

