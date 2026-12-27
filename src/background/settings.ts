import {
  AUTO_ACCEPT_DELAY_DEFAULT_SECONDS,
  AUTO_ACCEPT_DELAY_MAX_SECONDS,
  AUTO_ACCEPT_DELAY_MIN_SECONDS,
  SETTINGS_STORAGE_KEY,
} from "../shared/constants";
import { MAP_MESSAGE_PORT, normalizePositionMapMessages, patchMapMessages } from "../shared/picker-maps";
import type { ExtensionSettings, ProfileDefaultSide, ProfileDefaultState } from "../shared/messaging";
import { isLanguageCode } from "../shared/i18n/registry";

const KEY = SETTINGS_STORAGE_KEY;

function normalizeAutoAcceptDelaySeconds(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return AUTO_ACCEPT_DELAY_DEFAULT_SECONDS;
  }
  return Math.min(
    AUTO_ACCEPT_DELAY_MAX_SECONDS,
    Math.max(AUTO_ACCEPT_DELAY_MIN_SECONDS, Math.round(raw)),
  );
}

function isProfileDefaultState(raw: unknown): raw is ProfileDefaultState {
  return raw === "sidebar" || raw === "chip" || raw === "hidden";
}

function isProfileDefaultSide(raw: unknown): raw is ProfileDefaultSide {
  return raw === "ct" || raw === "t" || raw === "both";
}

function normalizeProfileDefaultState(raw: unknown): ProfileDefaultState {
  return isProfileDefaultState(raw) ? raw : "sidebar";
}

function normalizeProfileDefaultSide(raw: unknown): ProfileDefaultSide {
  return isProfileDefaultSide(raw) ? raw : "both";
}

export async function loadSettings(): Promise<ExtensionSettings> {
  await pendingSave;
  return readSettings();
}

async function readSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get(KEY);
  const raw = (stored[KEY] ?? {}) as Partial<ExtensionSettings>;
  return {
    extensionEnabled: raw.extensionEnabled ?? true,
    autoAcceptMatch: raw.autoAcceptMatch ?? true,
    autoAcceptDelaySeconds: normalizeAutoAcceptDelaySeconds(raw.autoAcceptDelaySeconds),
    profileOverlayEnabled: raw.profileOverlayEnabled ?? true,
    profileDefaultState: normalizeProfileDefaultState(raw.profileDefaultState),
    profileDefaultSide: normalizeProfileDefaultSide(raw.profileDefaultSide),
    roomScoutEnabled: raw.roomScoutEnabled ?? true,
    hideAdsEnabled: raw.hideAdsEnabled ?? true,
    classicLevelsEnabled: raw.classicLevelsEnabled ?? true,
    notificationMatchLinkEnabled: raw.notificationMatchLinkEnabled ?? true,
    roomStatsEnabled: raw.roomStatsEnabled ?? true,
    haveWeMetEnabled: raw.haveWeMetEnabled ?? true,
    teamEloEnabled: raw.teamEloEnabled ?? true,
    autoCopyIpEnabled: raw.autoCopyIpEnabled ?? true,
    seasonPeakEnabled: raw.seasonPeakEnabled ?? true,
    regionFlagEnabled: raw.regionFlagEnabled ?? true,
    recentFormEnabled: raw.recentFormEnabled ?? true,
    accountAgeEnabled: raw.accountAgeEnabled ?? true,
    steamHoursEnabled: raw.steamHoursEnabled ?? true,
    steamWidgetEnabled: raw.steamWidgetEnabled === true,
    mapPredictorEnabled: raw.mapPredictorEnabled ?? true,
    serverPingEnabled: raw.serverPingEnabled ?? true,
    positionPickerEnabled: raw.positionPickerEnabled ?? true,
    positionMapMessages: normalizePositionMapMessages(raw.positionMapMessages),
    language: isLanguageCode(raw.language) ? raw.language : undefined,
  };
}

// Both the toolbar and the in-page drawer send partial updates. Serialize the
// read and write together so changing one field cannot reset another.
let pendingSave = Promise.resolve();

export function saveSettings(partial: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const update = pendingSave.then(() => applySettingsPatch(partial));
  pendingSave = update.then(
    () => {},
    () => {},
  );
  return update;
}

async function applySettingsPatch(partial: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await readSettings();
  const sanitized: Partial<ExtensionSettings> = { ...partial };
  if (sanitized.steamWidgetEnabled !== undefined) {
    sanitized.steamWidgetEnabled = sanitized.steamWidgetEnabled === true;
  }
  if (sanitized.autoAcceptDelaySeconds !== undefined) {
    sanitized.autoAcceptDelaySeconds = normalizeAutoAcceptDelaySeconds(sanitized.autoAcceptDelaySeconds);
  }
  if (sanitized.profileDefaultState !== undefined) {
    sanitized.profileDefaultState = normalizeProfileDefaultState(sanitized.profileDefaultState);
  }
  if (sanitized.profileDefaultSide !== undefined) {
    sanitized.profileDefaultSide = normalizeProfileDefaultSide(sanitized.profileDefaultSide);
  }
  if (sanitized.language !== undefined && !isLanguageCode(sanitized.language)) {
    delete sanitized.language;
  }
  if (sanitized.positionMapMessages !== undefined) {
    sanitized.positionMapMessages = patchMapMessages(
      current.positionMapMessages,
      sanitized.positionMapMessages,
    );
  }
  const next: ExtensionSettings = { ...current, ...sanitized };
  await chrome.storage.local.set({ [KEY]: next });
  return next;
}

// Each settings view has its own draft. Chrome can close a popup before a
// pagehide message reaches the worker, so keep the debounce here.
export function listenForMapMessages(port: chrome.runtime.Port): void {
  if (port.name !== MAP_MESSAGE_PORT) return;
  const draft = new Map<string, { text: string; saving: boolean }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  async function flush(): Promise<void> {
    clearTimeout(timer);
    const batch = [...draft].filter(([, edit]) => !edit.saving);
    if (!batch.length) return;
    const patch: Record<string, string> = {};
    for (const [key, edit] of batch) {
      edit.saving = true;
      patch[key] = edit.text;
    }
    try {
      await saveSettings({ positionMapMessages: patch });
    } catch (error) {
      console.warn("[prefire] saving map messages failed:", error);
      // Only retry edits that still belong to this draft. A newer keystroke
      // replaces the entry even if its own save is already queued.
      for (const [, edit] of batch) edit.saving = false;
      return;
    }
    for (const [key, edit] of batch) {
      if (draft.get(key) === edit) draft.delete(key);
    }
    if (!closed) {
      try {
        port.postMessage(patch);
      } catch {
        // A popup can close between the storage write and its acknowledgement.
        closed = true;
      }
    }
  }

  port.onMessage.addListener((patch: Record<string, string> | null) => {
    if (!patch) {
      void flush();
      return;
    }
    for (const [key, text] of Object.entries(patch)) draft.set(key, { text, saving: false });
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  });
  port.onDisconnect.addListener(() => {
    closed = true;
    void flush();
  });
}
