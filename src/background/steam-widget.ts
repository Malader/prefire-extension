import { parseLifetimeBlock, STATS_STORAGE_KEY, STATS_TTL_MS } from "../shared/faceit-stats";
import { STEAM_COMMUNITY_PERMISSION, STEAM_PROFILE_PATH } from "../shared/constants";
import type { SteamFaceitPlayer } from "../shared/messaging";
import { isFaceitPlayerId, parseSteamStats, type SteamFaceitStats } from "../shared/steam-stats";
import { clearStatsSession, findSessionStats, saveSessionStats } from "./steam-stats-session";

interface PlayerRecord {
  id?: string;
  nickname?: string;
  platforms?: {
    steam?: {
      id64?: string;
    };
  };
  games?: {
    cs2?: {
      game_id?: string;
      skill_level?: number;
      faceit_elo?: number;
      region?: string;
    };
  };
}

interface CachedPlayer {
  expires: number;
  player: Promise<SteamFaceitPlayer | null>;
  playerId?: string;
  stats?: Promise<SteamFaceitStats | null>;
  failedUntil?: number;
}
const players = new Map<string, CachedPlayer>();
const retryAt = { users: 0, stats: 0 };
let requests = new AbortController();

export function stopSteamLookups(): void {
  requests.abort();
  requests = new AbortController();
  players.clear();
  clearStatsSession();
}

async function readFaceit<T>(service: keyof typeof retryAt, path: string): Promise<T | null> {
  const { signal } = requests;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted || Date.now() < retryAt[service]) return null;
    try {
      const response = await fetch(`https://www.faceit.com/api/${service}/v1/${path}`, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
      });
      if (signal.aborted) return null;
      if (response.ok) return await response.json();
      if (response.status === 429) {
        const header = response.headers.get("Retry-After") ?? "";
        const now = Date.now();
        const delay = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now;
        const wait = Number.isFinite(delay) ? Math.min(86_400_000, Math.max(1_000, delay)) : 60_000;
        retryAt[service] = Math.max(retryAt[service], now + wait);
      }
      if (response.status < 500) return null;
    } catch (error) {
      if (signal.aborted || error instanceof SyntaxError) return null;
    }
    if (!attempt) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

async function loadPlayer(steamId: string): Promise<PlayerRecord | null> {
  const data = await readFaceit<{
    payload?: PlayerRecord[];
  }>("users", `users?game=cs2&gameId=${steamId}`);
  if (!Array.isArray(data?.payload)) return null;
  // A search result is usable only when the game account and linked Steam account agree.
  const matches = data.payload.filter((row) => row?.games?.cs2?.game_id === steamId);
  if (matches.length !== 1) return null;
  const linked = matches[0].platforms?.steam?.id64;
  return linked && linked !== steamId ? null : matches[0];
}

function getPlayer(steamId: string, key: string): Promise<SteamFaceitPlayer | null> {
  const cached = players.get(key);
  if (cached && cached.expires > Date.now()) return cached.player;
  if (Date.now() < retryAt.users) return Promise.resolve(null);
  players.delete(key);
  if (players.size >= 100) players.delete(players.keys().next().value!);
  const entry: CachedPlayer = {
    expires: Date.now() + 15000,
    player: loadPlayer(steamId).then((row) => {
      const name = row?.nickname;
      const level = row?.games?.cs2?.skill_level;
      const elo = row?.games?.cs2?.faceit_elo;
      const region = row?.games?.cs2?.region;
      if (typeof name !== "string" || !/^[\w-]{1,32}$/.test(name)) return null;
      if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 10) return null;
      if (isFaceitPlayerId(row?.id)) entry.playerId = row.id.toLowerCase();
      entry.expires = Date.now() + 5 * 60000;
      return {
        nickname: name,
        level,
        elo: typeof elo === "number" && Number.isSafeInteger(elo) && elo > 0 ? elo : null,
        region:
          typeof region === "string" && /^[a-z]{2,5}$/i.test(region) ? region.toUpperCase() : undefined,
      };
    }),
  };
  players.set(key, entry);
  return entry.player;
}

async function requestStats(
  playerId: string,
  entry: CachedPlayer,
  incognito: boolean,
): Promise<SteamFaceitStats | null> {
  const { signal } = requests;
  const previous = incognito ? null : await findSessionStats(playerId);
  if (signal.aborted) return null;
  if (previous) {
    entry.expires = Math.min(entry.expires, previous.expires);
    return previous.stats;
  }
  // The lobby cache has fewer fields. Use it only if fresh career stats are unavailable.
  let cached: SteamFaceitStats | null = null;
  try {
    const saved = (await chrome.storage.local.get(STATS_STORAGE_KEY))[STATS_STORAGE_KEY];
    const hit = saved?.entries?.[`lifetime:${playerId}`];
    const age = Date.now() - hit?.at;
    if (
      !incognito &&
      age >= 0 &&
      age < STATS_TTL_MS &&
      Number.isSafeInteger(hit?.value?.matches) &&
      hit.value.matches >= 0
    ) {
      const { matches, winrate, kd, kills } = hit.value;
      cached = parseLifetimeBlock({ m1: matches, k6: winrate, k5: kd, k1: kills });
    }
    if (saved?.rateLimits?.stats > Date.now()) return cached;
  } catch {}
  if (signal.aborted || Date.now() < Math.max(retryAt.stats, entry.failedUntil ?? 0)) return cached;
  const raw = await readFaceit<unknown>("stats", `stats/users/${playerId}/games/cs2`);
  if (signal.aborted) return null;
  const stats = parseSteamStats(raw, playerId);
  if (!stats) {
    entry.failedUntil = retryAt.stats > Date.now() ? retryAt.stats : Date.now() + 30000;
    return cached;
  }
  if (!incognito) saveSessionStats(playerId, stats, signal);
  return stats;
}

export async function getSteamWidget(
  sender: chrome.runtime.MessageSender,
  steamId: string,
  stats: boolean,
): Promise<SteamFaceitPlayer | SteamFaceitStats | null> {
  if (!sender.tab || sender.frameId !== 0 || !sender.url?.startsWith("https://steamcommunity.com/"))
    return null;
  if (typeof steamId !== "string" || !/^\d{17}$/.test(steamId)) return null;
  const accountId = BigInt(steamId) - 76561197960265728n;
  if (accountId <= 0n || accountId > 0xffffffffn) return null;
  const url = new URL(sender.url);
  const path = STEAM_PROFILE_PATH.exec(url.pathname);
  if (!path || (path[1] && path[1] !== steamId)) return null;
  const { signal } = requests;
  if (!(await chrome.permissions.contains({ origins: [STEAM_COMMUNITY_PERMISSION] })) || signal.aborted)
    return null;
  // Keep the two browsing modes separate even while they share a running worker.
  const incognito = !!sender.tab.incognito;
  const key = incognito ? `private:${steamId}` : steamId;
  if (!stats) {
    const player = await getPlayer(steamId, key);
    return signal.aborted ? null : player;
  }
  const entry = players.get(key);
  if (!entry?.playerId || entry.expires <= Date.now()) return null;
  if (!entry.stats) {
    entry.stats = requestStats(entry.playerId, entry, incognito).then((result) => {
      if (!result || result.adr === undefined) entry.stats = undefined;
      return result;
    });
  }
  const result = await entry.stats;
  return signal.aborted ? null : result;
}
