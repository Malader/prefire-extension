import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { onContextInvalidated, sendMessage } from "../../shared/messaging";
import { ownerId, renderPlayer, renderStats } from "./widget";

async function mount(): Promise<void> {
  const column = document.querySelector(".profile_rightcol");
  if (!column || document.getElementById("prefire-steam-widget")) return;
  const path = location.pathname;
  const steamId64 = ownerId(path);
  if (!steamId64) return;
  const host = document.createElement("div");
  const navigation = (
    window as Window & {
      navigation?: EventTarget;
    }
  ).navigation;
  host.id = "prefire-steam-widget";
  host.hidden = true;
  column.prepend(host);

  function remove(): void {
    host.remove();
    navigation?.removeEventListener("currententrychange", onNavigation);
    if (chrome.runtime?.id) chrome.storage.onChanged.removeListener(onChanged);
  }

  function onNavigation(): void {
    if (location.pathname !== path) remove();
  }

  function onChanged(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
    if (area !== "local" || !changes[SETTINGS_STORAGE_KEY]) return;
    const next = changes[SETTINGS_STORAGE_KEY].newValue;
    if (next?.extensionEnabled === false || next?.steamWidgetEnabled !== true) remove();
  }

  chrome.storage.onChanged.addListener(onChanged);
  navigation?.addEventListener("currententrychange", onNavigation);
  onContextInvalidated(remove);

  const player = await sendMessage({
    kind: "get_steam_faceit_player",
    steamId64,
  });
  if (!host.isConnected || !player?.ok || !player.data || location.pathname !== path) return remove();
  const link = renderPlayer(host, player.data);
  host.hidden = false;

  // Show the linked account immediately. A slower stats request may finish after navigation.
  const stats = await sendMessage({
    kind: "get_steam_faceit_stats",
    steamId64,
  });
  if (!host.isConnected || location.pathname !== path) return remove();
  if (stats?.ok && stats.data) renderStats(link, stats.data);
}

void mount();
