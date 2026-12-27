import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { handleContextError } from "../../shared/messaging";
import { getLanguage, resolveLanguage, setLanguage } from "../../shared/i18n";

export interface LanguageGate {
  ready: Promise<void>;
}

function readLanguageField(blob: unknown): unknown {
  if (!blob || typeof blob !== "object") return undefined;
  return "language" in blob ? blob.language : undefined;
}

function applyBlobLanguage(blob: unknown): void {
  setLanguage(resolveLanguage(readLanguageField(blob)));
}

export function gateLanguage(rerender: () => void): LanguageGate {
  let sawLiveChange = false;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(SETTINGS_STORAGE_KEY in changes)) return;
    sawLiveChange = true;
    const next = resolveLanguage(readLanguageField(changes[SETTINGS_STORAGE_KEY].newValue));
    if (next === getLanguage()) return;
    setLanguage(next);
    rerender();
  });

  const ready = (async () => {
    try {
      const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
      if (!sawLiveChange) applyBlobLanguage(got?.[SETTINGS_STORAGE_KEY]);
    } catch (e) {
      if (handleContextError(e)) return;
      if (!sawLiveChange) applyBlobLanguage(undefined);
    }
  })();
  return { ready };
}
