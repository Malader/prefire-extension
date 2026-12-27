import {
  AUTO_ACCEPT_CANCEL_SYNC_KEY,
  AUTO_ACCEPT_DELAY_MIN_SECONDS,
  AUTO_ACCEPT_DELAY_MAX_SECONDS,
  SETTINGS_STORAGE_KEY,
} from "../../shared/constants";
import {
  handleContextError,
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

const CANCEL_SUPPRESS_MS = 30_000;

let revision = 0;
let refreshing = false;
let storedCancel: Promise<number | undefined> | undefined;
let watcher: AutoAcceptWatcher | null = null;
let delaySeconds: number;
let pending: DelayedAcceptHandle | null = null;

function canAccept(): boolean {
  return !refreshing && watcher?.isRunning === true && ensureContextAlive();
}

function stopAutoAccept(): void {
  revision++;
  refreshing = false;
  storedCancel = undefined;
  watcher?.stop();
  pending?.cancel();
  pending = null;
}

function ensureWatcher(): AutoAcceptWatcher {
  if (!watcher) {
    watcher = new AutoAcceptWatcher({
      onReadyCheck: (accept, info) => {
        if (!canAccept()) return;

        pending?.cancel();

        pending = scheduleDelayedAccept({
          seconds: delaySeconds,
          readyCheck: info,
          canAccept,
          onAccept: accept,
          onUserCancel: () => {
            suppressCancelledMatch();
            broadcastUserCancel();
          },
        });
      },
    });
  }
  return watcher;
}

// Every refresh shares the initial cancellation check, even with a zero-second delay.
async function readStoredCancel(): Promise<number | undefined> {
  const got = await chrome.storage.local.get(AUTO_ACCEPT_CANCEL_SYNC_KEY);
  const stamp = got[AUTO_ACCEPT_CANCEL_SYNC_KEY];
  return typeof stamp === "number" ? stamp : undefined;
}

async function loadAndApply(): Promise<void> {
  // A slow response must not re-enable a watcher that another tab just disabled.
  const request = ++revision;
  refreshing = true;

  // A running countdown may finish only after the new settings are confirmed.
  watcher?.stop();
  try {
    const stamp = await (storedCancel ??= readStoredCancel());
    if (request !== revision || !ensureContextAlive()) return;
    if (stamp !== undefined) {
      const remaining = stamp + CANCEL_SUPPRESS_MS - Date.now();
      if (remaining > 0 && remaining <= CANCEL_SUPPRESS_MS) ensureWatcher().suppressFor(remaining);
    }

    const res = await sendMessage({ kind: "get_settings" });
    if (request !== revision || !ensureContextAlive()) return;
    const next = res?.ok === true ? res.data : undefined;
    if (
      next?.extensionEnabled !== true ||
      next.autoAcceptMatch !== true ||
      !Number.isInteger(next.autoAcceptDelaySeconds) ||
      next.autoAcceptDelaySeconds < AUTO_ACCEPT_DELAY_MIN_SECONDS ||
      next.autoAcceptDelaySeconds > AUTO_ACCEPT_DELAY_MAX_SECONDS
    ) {
      stopAutoAccept();
      return;
    }
    setLanguage(resolveLanguage(next.language));
    delaySeconds = next.autoAcceptDelaySeconds;
    refreshing = false;
    ensureWatcher().start();
  } catch (error) {
    if (handleContextError(error) || request !== revision) return;
    stopAutoAccept();
  }
}

function suppressCancelledMatch(): void {
  // A live cancellation supersedes the timestamp read at startup.
  storedCancel = Promise.resolve(undefined);
  ensureWatcher().suppressFor(CANCEL_SUPPRESS_MS);
  pending?.cancel();
  pending = null;
  if (refreshing) void loadAndApply();
}

onContextInvalidated(stopAutoAccept);

function broadcastUserCancel(): void {
  try {
    void chrome.storage.local.set({ [AUTO_ACCEPT_CANCEL_SYNC_KEY]: Date.now() }).catch(() => {});
  } catch {}
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !ensureContextAlive()) return;
  if (changes[AUTO_ACCEPT_CANCEL_SYNC_KEY]) {
    suppressCancelledMatch();

    try {
      const current = findReadyCheck();
      if (current) markHandled(current.container);
    } catch {}
  }
  const change = changes[SETTINGS_STORAGE_KEY];
  if (!change) return;
  const raw = change.newValue as Partial<ExtensionSettings> | undefined;
  if (!raw || raw.extensionEnabled === false || raw.autoAcceptMatch === false) {
    stopAutoAccept();
    return;
  }
  void loadAndApply();
});

void loadAndApply();
