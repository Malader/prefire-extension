export const STEAM_COMMUNITY_PERMISSION = "https://steamcommunity.com/*";
export const STEAM_PROFILE_PATH = /^\/(?:profiles\/(\d{17})|id\/[^/]+)\/?$/;
export const SETTINGS_STORAGE_KEY = "prefire_settings_v1";
export const AUTO_ACCEPT_CANCEL_SYNC_KEY = "prefire.autoAcceptCancelledAt";
export const AUTO_ACCEPT_DELAY_MIN_SECONDS = 0;
export const AUTO_ACCEPT_DELAY_MAX_SECONDS = 10;
export const AUTO_ACCEPT_DELAY_DEFAULT_SECONDS = 3;
export const BETA_MAPS: ReadonlySet<string> = new Set(["mirage"]);
const MAP_DISPLAY_OVERRIDES: Record<string, string> = {
  de_dust2: "Dust2",
  de_cbble: "Cobblestone",
};

export function faceitMapToDisplay(mapId: string): string {
  if (!mapId) return mapId;
  const lower = mapId.toLowerCase();
  if (MAP_DISPLAY_OVERRIDES[lower]) return MAP_DISPLAY_OVERRIDES[lower];
  const stripped = lower.replace(/^(de|cs)_/, "");
  if (!stripped) return mapId;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

export function matchMapName(mapId: string, mapNames: readonly string[]): string | null {
  if (!mapId) return null;
  const candidates = new Set([mapId.toLowerCase(), faceitMapToDisplay(mapId).toLowerCase()]);
  for (const name of mapNames) {
    if (candidates.has(name.toLowerCase())) return name;
  }
  return null;
}
