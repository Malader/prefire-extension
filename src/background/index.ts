import { sampleProfile, sampleMaps, sampleRadar } from "./sample";
import { SETTINGS_STORAGE_KEY, STEAM_COMMUNITY_PERMISSION } from "../shared/constants";
import { loadSettings, saveSettings, listenForMapMessages } from "./settings";
import { measureServerPing } from "./ping-probe";
import { getSteamHours } from "./steam-hours";
import { getSteamWidget } from "./steam-widget";
import { revokeSteamWidget, syncSteamWidget } from "./steam-registration";
import { lobbyEncounters } from "./hwm-session";
import {
  EXTENSION_DISABLED_ERROR,
  type ExtensionSettings,
  type MessageRequest,
} from "../shared/messaging";

chrome.runtime.onConnect.addListener(listenForMapMessages);

chrome.permissions?.onAdded?.addListener(({ origins }) => {
  if (!origins?.includes(STEAM_COMMUNITY_PERMISSION)) return;
  syncSteamWidget();
  void chrome.tabs.query({ url: "https://www.faceit.com/*" }).then((tabs) => {
    for (const tab of tabs) {
      if (tab.id === undefined) continue;
      void chrome.tabs.sendMessage(tab.id, { kind: "steam_access_granted" }).catch(() => {});
    }
  });
});
chrome.runtime.onStartup?.addListener(syncSteamWidget);
chrome.permissions?.onRemoved?.addListener(({ origins }) => {
  if (origins?.includes(STEAM_COMMUNITY_PERMISSION)) void revokeSteamWidget();
});

let pingRequests = new AbortController();
chrome.storage.onChanged?.addListener((changes, area) => {
  const updated = changes[SETTINGS_STORAGE_KEY];
  if (area !== "local" || !updated) return;
  const settings = updated.newValue as Partial<ExtensionSettings> | undefined;
  const previous = updated.oldValue as Partial<ExtensionSettings> | undefined;
  if (
    settings?.steamWidgetEnabled !== previous?.steamWidgetEnabled ||
    settings?.extensionEnabled !== previous?.extensionEnabled
  ) {
    syncSteamWidget();
  }
  if (settings?.extensionEnabled === false || settings?.serverPingEnabled === false) {
    pingRequests.abort();
  } else if (pingRequests.signal.aborted) {
    pingRequests = new AbortController();
  }
});

async function dispatch(
  request: MessageRequest,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> {
  // The user must be able to open settings and turn the extension back on.
  switch (request.kind) {
    case "get_settings":
      return loadSettings();
    case "set_settings":
      return saveSettings(request.settings);
    case "open_options":
      return chrome.runtime.openOptionsPage();
    case "remount_overlay":
      return;
  }

  // A tab may still be running with old settings when the worker receives its request.
  const settings = await loadSettings();
  if (!settings.extensionEnabled) throw new Error(EXTENSION_DISABLED_ERROR);

  switch (request.kind) {
    case "lobby_encounters":
      if (!settings.roomScoutEnabled || !settings.haveWeMetEnabled) {
        throw new Error(EXTENSION_DISABLED_ERROR);
      }
      if (!sender.tab || sender.tab.incognito || sender.origin !== "https://www.faceit.com") return null;
      return lobbyEncounters(request);

    case "get_steam_faceit_player":
    case "get_steam_faceit_stats":
      if (!settings.steamWidgetEnabled) return null;
      return getSteamWidget(sender, request.steamId64, request.kind === "get_steam_faceit_stats");

    case "get_steam_hours":
    case "get_allowed_steam_hours":
      if (!settings.roomScoutEnabled || !settings.roomStatsEnabled || !settings.steamHoursEnabled) {
        return { status: "unavailable" };
      }
      if (request.kind === "get_steam_hours" && request.source !== "steam") {
        return getSteamHours(request.steamId64, "decapi");
      }
      if (await chrome.permissions.contains({ origins: [STEAM_COMMUNITY_PERMISSION] })) {
        return getSteamHours(request.steamId64, "steam");
      }
      return request.kind === "get_allowed_steam_hours" ? null : { status: "error" };

    case "measure_ping":
      if (!settings.serverPingEnabled) return null;
      return measureServerPing(request, pingRequests.signal);

    // All report data in the public build comes from local fixtures.
    case "list_maps":
      return sampleMaps;
    case "get_player_profile":
      return sampleProfile(request.map_name);
    case "fetch_radar_image":
      return sampleRadar;

    default:
      return unknownRequest(request);
  }
}

function unknownRequest(_request: never): never {
  throw new Error("Unknown extension message");
}

chrome.runtime.onMessage.addListener((request: MessageRequest, sender, sendResponse) => {
  void dispatch(request, sender).then(
    (data) => sendResponse({ ok: true, data }),
    (error: unknown) =>
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }),
  );
  // Keep the response channel open until dispatch settles.
  return true;
});

chrome.runtime.onInstalled.addListener(() => syncSteamWidget());
