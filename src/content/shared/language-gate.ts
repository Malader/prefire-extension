/**
 * Language gate for content-script entry points, the i18n sibling of
 * enabled-gate.ts. Two jobs:
 *
 *   1. BEFORE first render, read the typed settings blob straight from
 *      chrome.storage.local (the same key + read the enabled-gate uses, so a
 *      disabled extension never wakes the service worker) and apply
 *      `setLanguage(resolveLanguage(blob.language))`. Callers await `ready`
 *      before mounting so the first paint is already in the right language.
 *
 *   2. React live to `chrome.storage.onChanged`: when the EFFECTIVE language
 *      (stored code, or auto-detected when unset) changes, switch it and call
 *      the entry point's `rerender()` (teardown + mount via its existing
 *      start/stop hooks) so open overlays re-localise without a page reload.
 *
 * A missing/unreadable blob resolves to auto-detection, the default before any
 * explicit choice. Context invalidation is handled like enabled-gate: the first
 * failed chrome.* call is terminal and simply stops further work.
 */

import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { handleContextError } from "../../shared/messaging";
import { getLanguage, resolveLanguage, setLanguage } from "../../shared/i18n";

export interface LanguageGate {
  /** Resolves once the initial language has been read and applied. Await this
   *  before the first mount so nothing renders in the wrong language. */
  ready: Promise<void>;
}

function readLanguageField(blob: unknown): unknown {
  if (!blob || typeof blob !== "object") return undefined;
  return (blob as { language?: unknown }).language;
}

/** Apply the effective language for a settings blob (stored code or auto). */
function applyBlobLanguage(blob: unknown): void {
  setLanguage(resolveLanguage(readLanguageField(blob)));
}

/**
 * Install the language gate. `rerender` is invoked whenever a live settings
 * change flips the effective language, the entry point should tear down and
 * re-mount its UI (reusing its start()/stop() hooks) so the new strings show.
 */
export function gateLanguage(rerender: () => void): LanguageGate {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(SETTINGS_STORAGE_KEY in changes)) return;
    const next = resolveLanguage(readLanguageField(changes[SETTINGS_STORAGE_KEY].newValue));
    if (next === getLanguage()) return; // unrelated setting changed
    setLanguage(next);
    rerender();
  });

  const ready = (async () => {
    try {
      const got = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
      applyBlobLanguage(got?.[SETTINGS_STORAGE_KEY]);
    } catch (e) {
      // A dead context throws here too; any other read failure just leaves the
      // language at its auto-detected default (already applied at module load).
      if (handleContextError(e)) return;
      applyBlobLanguage(undefined);
    }
  })();

  return { ready };
}
