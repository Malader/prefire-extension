import { SETTINGS_STORAGE_KEY } from "../shared/constants";
import { resolveLanguage, setLanguage, t } from "../shared/i18n";
import type { ExtensionSettings } from "../shared/messaging";

const frame = document.querySelector<HTMLIFrameElement>("#settings-frame");
if (frame) {
  // The toolbar has a fixed viewport. The same page resizes its parent when opened in the drawer.
  frame.src = chrome.runtime.getURL("src/options/options.html") + "#popup";
  void chrome.storage.local
    .get(SETTINGS_STORAGE_KEY)
    .then((stored) => {
      const settings = stored?.[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
      setLanguage(resolveLanguage(settings?.language));
      frame.title = t("launcher.settingsTitle");
    })
    .catch(() => {
      frame.title = t("launcher.settingsTitle");
    });
}
