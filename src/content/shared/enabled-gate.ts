import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { handleContextError, onContextInvalidated } from "../../shared/messaging";

export interface EnabledGateHooks {
  start(): void;
  stop(): void;
}

export interface EnabledGate {
  isRunning(): boolean;
}

export interface EnabledGateOptions {
  featureKey?:
    | "profileOverlayEnabled"
    | "roomScoutEnabled"
    | "hideAdsEnabled"
    | "classicLevelsEnabled"
    | "notificationMatchLinkEnabled";
}

function readEnabled(blob: unknown, featureKey?: string): boolean {
  if (!blob || typeof blob !== "object") return true;
  const b = blob as Record<string, unknown>;
  if (b.extensionEnabled === false) return false;
  if (featureKey && b[featureKey] === false) return false;
  return true;
}

export function gateContentScript(hooks: EnabledGateHooks, opts: EnabledGateOptions = {}): EnabledGate {
  let running = false;
  let sawLiveChange = false;
  let contextDead = false;
  const apply = (enabled: boolean): void => {
    if (contextDead) return;
    if (enabled === running) return;
    running = enabled;
    if (enabled) hooks.start();
    else hooks.stop();
  };
  onContextInvalidated(() => {
    contextDead = true;
    sawLiveChange = true;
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
      if (handleContextError(e)) return;
    }
    // A settings event can beat the initial storage read. Keep the newer decision.
    if (!sawLiveChange) apply(initial);
  })();
  return { isRunning: () => running };
}
