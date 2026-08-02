/**
 * Master kill-switch gate for content-script entry points. Entry points that
 * have their own options toggle additionally pass a per-feature key
 * (see EnabledGateOptions.featureKey), both switches gate identically.
 *
 * Reads `extensionEnabled` from the typed settings blob BEFORE the entry point
 * mounts anything (no watchers, no observers, no DOM until the read lands),
 * then reacts live to `chrome.storage.onChanged`:
 *   ON  → OFF  calls `stop()`, the entry point tears everything down;
 *   OFF → ON   calls `start()`, the entry point boots exactly like on load.
 * No page reload is required in either direction.
 *
 * The setting is read straight from chrome.storage.local (not via a
 * get_settings round-trip) so a disabled extension doesn't even wake the
 * service worker from its content scripts. A missing blob/key or a storage
 * failure counts as enabled, the default is on, and the background guard
 * still refuses network messages if storage was merely unreadable here.
 *
 * Context invalidation: when the extension is reloaded/updated the injected
 * script is orphaned and every chrome.* call throws. The gate subscribes to
 * the module-level onContextInvalidated notification (shared/messaging.ts) and
 * treats it as a terminal OFF: `stop()` runs once and the gate never restarts.
 */

import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { handleContextError, onContextInvalidated } from "../../shared/messaging";

export interface EnabledGateHooks {
  /** Boot the entry point (mount UI, start navigation watchers, …). */
  start(): void;
  /** Tear everything down (destroy overlays, stop watchers/observers, …).
   *  Only ever called after a matching start(). */
  stop(): void;
}

export interface EnabledGate {
  /** Current gate state: true while start() is in effect. */
  isRunning(): boolean;
}

export interface EnabledGateOptions {
  /**
   * Per-feature enable switch inside the same typed settings blob (e.g.
   * `profileOverlayEnabled` for the player-page overlay, `roomScoutEnabled`
   * for the match-room UI). When set, the gate runs only while BOTH the
   * master kill-switch AND this key are on; live changes to either key
   * start/stop the entry point identically. A missing key counts as enabled,
   * blobs predating the setting keep their behaviour.
   */
  featureKey?: "profileOverlayEnabled" | "roomScoutEnabled" | "hideAdsEnabled";
}

function readEnabled(blob: unknown, featureKey?: string): boolean {
  if (!blob || typeof blob !== "object") return true;
  const b = blob as Record<string, unknown>;
  if (b.extensionEnabled === false) return false;
  if (featureKey && b[featureKey] === false) return false;
  return true;
}

export function gateContentScript(
  hooks: EnabledGateHooks,
  opts: EnabledGateOptions = {},
): EnabledGate {
  let running = false;
  // A live onChanged event always beats the initial read: if the user flips
  // the switch while the first get() is still in flight, the stale snapshot
  // must not override the fresh value.
  let sawLiveChange = false;
  // Set once the extension context dies under this page (extension reloaded/
  // updated while the script stayed injected): tear down and never restart.
  let contextDead = false;

  const apply = (enabled: boolean): void => {
    if (contextDead) return;
    if (enabled === running) return;
    running = enabled;
    if (enabled) hooks.start();
    else hooks.stop();
  };

  // Orphaned script: the first failed chrome.* call anywhere in this page
  // (see ../../shared/messaging.ts) tears this entry point down for good.
  onContextInvalidated(() => {
    contextDead = true;
    sawLiveChange = true; // a late initial read must not resurrect anything
    if (running) {
      running = false;
      hooks.stop();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(SETTINGS_STORAGE_KEY in changes)) return;
    sawLiveChange = true;
    apply(readEnabled(changes[SETTINGS_STORAGE_KEY].newValue, opts.featureKey));
  });

  void (async () => {
    let initial = true;
    try {
      const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
      initial = readEnabled(got?.[SETTINGS_STORAGE_KEY], opts.featureKey);
    } catch (e) {
      // A dead context (storage throws "Extension context invalidated" on an
      // orphaned script too) must NOT start anything; any other storage
      // failure falls back to the default (enabled), the background guard
      // still refuses network messages if storage was merely unreadable here.
      if (handleContextError(e)) return;
    }
    if (!sawLiveChange) apply(initial);
  })();

  return { isRunning: () => running };
}
