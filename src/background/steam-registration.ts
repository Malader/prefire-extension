import widgetFile from "../content/steam/index.ts?script&iife";
import { STEAM_COMMUNITY_PERMISSION, STEAM_PROFILE_PATH } from "../shared/constants";
import { loadSettings, saveSettings } from "./settings";
import { stopSteamLookups } from "./steam-widget";

const id = "prefire-steam-widget";
const matches = ["https://steamcommunity.com/id/*", "https://steamcommunity.com/profiles/*"];

async function sync(version: number): Promise<void> {
  const { extensionEnabled, steamWidgetEnabled } = await loadSettings();
  const enabled =
    extensionEnabled &&
    steamWidgetEnabled &&
    (await chrome.permissions.contains({ origins: [STEAM_COMMUNITY_PERMISSION] }));

  const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (version !== latest) return;
  if (!enabled) {
    stopSteamLookups();
    if (registered) await chrome.scripting.unregisterContentScripts({ ids: [id] });
    return;
  }
  const script = { id, matches, js: [widgetFile], runAt: "document_end" as const };
  if (!registered) await chrome.scripting.registerContentScripts([script]);
  else if (registered.js?.[0] !== widgetFile) await chrome.scripting.updateContentScripts([script]);
  // Registration covers future navigations. Open profiles need a one-time injection.
  const tabs = await chrome.tabs.query({ url: matches });
  if (version !== latest) return;
  for (const tab of tabs) {
    if (!tab.id || tab.discarded || !tab.url?.startsWith("https://steamcommunity.com/")) continue;
    if (!STEAM_PROFILE_PATH.test(new URL(tab.url).pathname)) continue;
    void chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: [widgetFile] })
      .catch(() => {});
  }
}

// A permission prompt can finish after the user has turned the widget off.
let pending = Promise.resolve();
let latest = 0;

export function syncSteamWidget(): Promise<void> {
  const version = ++latest;
  pending = pending
    .then(() => (version === latest ? sync(version) : undefined))
    .catch((error) => console.warn("[Prefire] Steam widget:", error));
  return pending;
}

export async function revokeSteamWidget(): Promise<void> {
  latest++;
  stopSteamLookups();
  if ((await loadSettings()).steamWidgetEnabled) {
    await saveSettings({ steamWidgetEnabled: false });
  }
  await syncSteamWidget();
}
