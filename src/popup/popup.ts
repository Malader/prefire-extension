/**
 * The toolbar popup is just a fixed-size frame around the extension's own
 * options page, the same UI the in-page FACEIT settings drawer embeds. The
 * src is set here (not inline) because MV3's extension-page CSP forbids inline
 * scripts. One settings screen, reachable identically from the toolbar icon and
 * from the Prefire button on faceit.com.
 */
// `#popup` tells the options page to render in normal fill mode (full-height
// rail) rather than the drawer's hug-content mode, so it fills this fixed-size
// window instead of leaving empty space below a short section.
import { SETTINGS_STORAGE_KEY } from "../shared/constants";
import { resolveLanguage, setLanguage, t } from "../shared/i18n";

const frame = document.getElementById("settings-frame") as HTMLIFrameElement | null;
if (frame) {
  frame.src = chrome.runtime.getURL("src/options/options.html") + "#popup";
  // The frame's accessible title is localised (the options page inside handles
  // the rest of its own i18n). Read the stored language first; undefined = auto.
  void chrome.storage.local
    .get(SETTINGS_STORAGE_KEY)
    .then((got) => {
      const blob = got?.[SETTINGS_STORAGE_KEY] as { language?: unknown } | undefined;
      setLanguage(resolveLanguage(blob?.language));
      frame.title = t("launcher.settingsTitle");
    })
    .catch(() => {
      frame.title = t("launcher.settingsTitle");
    });
}
