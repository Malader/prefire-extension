import { isFaceitPlayerId, type SteamFaceitStats } from "../shared/steam-stats";

const KEY = "prefire.steamStats.v1";
const TTL = 5 * 60000;
const LIMIT = 100;

type Entry = {
  playerId: string;
  expires: number;
  stats: SteamFaceitStats;
};
let writes = Promise.resolve();

async function entries(): Promise<Entry[]> {
  const saved = (await chrome.storage.session.get(KEY))[KEY];
  if (!Array.isArray(saved)) return [];
  const now = Date.now();
  return saved
    .slice(-LIMIT)
    .filter(
      (item) =>
        isFaceitPlayerId(item?.playerId) &&
        Number.isFinite(item.expires) &&
        item.expires > now &&
        item.expires <= now + TTL &&
        Number.isSafeInteger(item.stats?.matches) &&
        item.stats.matches >= 0,
    );
}

export async function findSessionStats(playerId: string): Promise<Entry | null> {
  if (!chrome.storage?.session) return null;
  try {
    await writes;
    return (await entries()).find((item) => item.playerId === playerId) ?? null;
  } catch {
    return null;
  }
}

export function saveSessionStats(playerId: string, stats: SteamFaceitStats, signal: AbortSignal): void {
  const storage = chrome.storage?.session;
  if (!storage || signal.aborted || stats.matches === null) return;
  const expires = Date.now() + TTL;
  writes = writes
    .then(async () => {
      const kept = (await entries()).filter((item) => item.playerId !== playerId).slice(1 - LIMIT);
      if (!signal.aborted) await storage.set({ [KEY]: [...kept, { playerId, expires, stats }] });
    })
    .catch(() => {});
}

export function clearStatsSession(): void {
  const storage = chrome.storage?.session;
  if (storage) writes = writes.then(() => storage.remove(KEY)).catch(() => {});
}
