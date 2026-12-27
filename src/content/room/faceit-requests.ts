import {
  STATS_STORAGE_KEY as STORAGE_KEY,
  STATS_TTL_MS as CACHE_TTL_MS,
} from "../../shared/faceit-stats";

const FETCH_TIMEOUT_MS = 8_000;
const ATTEMPT_DELAYS_MS = [0, 1_000, 3_000];
const MAX_CONCURRENT = 11;
const RATE_LIMIT_COOLDOWN_MS = 15_000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 24 * 60 * 60 * 1000;

export type ApiFamily =
  | "match-rounds"
  | "stats"
  | "skills"
  | "history"
  | "session"
  | "match"
  | "activity";

function familyOf(url: string): ApiFamily {
  if (url.includes("/api/statistics/v1/")) return "match-rounds";
  if (url.includes("/api/match-history/")) return "history";
  if (url.includes("/api/skills/")) return "skills";
  if (url.includes("/api/match/v2/")) return "match";
  if (url.includes("/api/users/v1/")) return "session";
  if (url.includes("/api/activity/v1/")) return "activity";
  return "stats";
}

// Separate budgets let the roster load even when one statistics feed is cooling down.
const lastRequestAtByFamily: Partial<Record<ApiFamily, number>> = {};
const rateLimitedUntilByFamily: Partial<Record<ApiFamily, number>> = {};

export function msUntilFamilyFree(family: ApiFamily, gapMs: number): number {
  return Math.max(0, (lastRequestAtByFamily[family] ?? 0) + gapMs - Date.now());
}

export function isRateLimited(family: ApiFamily = "match-rounds"): boolean {
  return rateLimitRemaining(family) > 0;
}

export function rateLimitRemaining(family: ApiFamily): number {
  return Math.max(0, (rateLimitedUntilByFamily[family] ?? 0) - Date.now());
}

async function tripRateLimit(family: ApiFamily, retryAfterMs: number | null): Promise<void> {
  const wait = Math.min(retryAfterMs ?? RATE_LIMIT_COOLDOWN_MS, RATE_LIMIT_COOLDOWN_MAX_MS);
  rateLimitedUntilByFamily[family] = Math.max(rateLimitedUntilByFamily[family] ?? 0, Date.now() + wait);
  // A reload during a cooldown must not start another round of requests.
  await persistNow();
}

let activeSlots = 0;
const slotWaiters: Array<() => void> = [];

export async function withSlot<T>(job: () => Promise<T>): Promise<T> {
  if (activeSlots < MAX_CONCURRENT) {
    activeSlots++;
  } else {
    await new Promise<void>((resume) => slotWaiters.push(resume));
  }

  try {
    return await job();
  } finally {
    // Hand the slot straight to the next waiter. A new caller cannot take it mid-handoff.
    const next = slotWaiters.shift();
    if (next) next();
    else activeSlots--;
  }
}

interface CacheEntry {
  at: number;
  value: unknown;
}

interface Snapshot {
  entries?: Record<string, CacheEntry>;
  rateLimits?: Partial<Record<ApiFamily, number>>;
}

const cache = new Map<string, CacheEntry>();
const PERSIST_MAX_ENTRIES = 300;
export const EMPTY_CACHE_TTL_MS = 60 * 1000;
export const ACTIVITY_KEY_PREFIX = "activity:";
export const SHARED_KEY_PREFIX = "shared:";
export const SEASONS_KEY = "seasons:cs2";
const SEASONS_TTL_MS = 6 * 60 * 60 * 1000;
const ACTIVITY_TTL_MS = 3 * 60 * 1000;

// A successful response may still be incomplete. Give it a shorter lifetime so
// a missing page or a delayed season update can recover on the next visit.
function isEmptyResponse(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (value instanceof Map) return [...value.values()].every((item) => item === null);
  if (!value || typeof value !== "object") return false;

  if ("matches" in value && Array.isArray(value.matches)) return value.matches.length === 0;
  if ("points" in value && "seasonMatches" in value) {
    return (
      !Array.isArray(value.points) ||
      value.points.length === 0 ||
      ("complete" in value && value.complete === false)
    );
  }
  if ("eloHistory" in value && "isCalibrating" in value) {
    return !value.isCalibrating && (!Array.isArray(value.eloHistory) || value.eloHistory.length === 0);
  }
  return "point" in value && value.point === null;
}

function ttlFor(key: string, value?: unknown): number {
  // Multiple widgets can share the same pending lookup. A later one may belong to a different account.
  if (key === "self") return 0;
  if (key.startsWith(ACTIVITY_KEY_PREFIX)) return ACTIVITY_TTL_MS;
  if (isEmptyResponse(value)) return EMPTY_CACHE_TTL_MS;
  if (key === SEASONS_KEY) return SEASONS_TTL_MS;
  return CACHE_TTL_MS;
}

// Keep the viewer ID, activity and shared matches in this tab. The bulk response
// is a Map, so persist only the individual player records extracted from it.
function isPersistable(key: string): boolean {
  return (
    key !== "self" &&
    !key.startsWith("lifetime-bulk:") &&
    !key.startsWith("self-maps:") &&
    !key.startsWith(ACTIVITY_KEY_PREFIX) &&
    !key.startsWith(SHARED_KEY_PREFIX)
  );
}

function storageAvailable(): boolean {
  try {
    return typeof chrome !== "undefined" && !!chrome.storage?.local;
  } catch {
    return false;
  }
}

let hydratePromise: Promise<void> | null = null;

function mergeSnapshot(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const { entries, rateLimits } = raw as Snapshot;
  const now = Date.now();

  // Another tab can finish a write while this tab is reading the previous snapshot.
  // Never shorten a cooldown or replace newer data with an older response.
  if (rateLimits) {
    for (const family of Object.keys(rateLimits) as ApiFamily[]) {
      const until = rateLimits[family];
      if (typeof until === "number" && Number.isFinite(until) && until > now) {
        rateLimitedUntilByFamily[family] = Math.max(rateLimitedUntilByFamily[family] ?? 0, until);
      }
    }
  }
  for (const [key, entry] of Object.entries(entries ?? {})) {
    if (!entry || !Number.isFinite(entry.at) || !isPersistable(key)) continue;
    if (now - entry.at >= ttlFor(key, entry.value)) continue;
    if (entry.at > (cache.get(key)?.at ?? -1)) cache.set(key, entry);
  }
}

function onStatsChanged(changes: Record<string, chrome.storage.StorageChange>, area: string): void {
  if (area === "local" && changes[STORAGE_KEY]) mergeSnapshot(changes[STORAGE_KEY].newValue);
}

function hydrate(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    if (!storageAvailable()) return;
    try {
      chrome.storage.onChanged?.addListener(onStatsChanged);
      mergeSnapshot((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]);
    } catch {
      // In-memory reads still work if storage disappears during an extension update.
    }
  })();
  return hydratePromise;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function persistNow(): Promise<void> {
  if (!storageAvailable()) return;
  await exclusive("cache", async () => {
    try {
      mergeSnapshot((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]);

      const now = Date.now();
      const live = [...cache.entries()].filter(
        ([k, v]) => isPersistable(k) && now - v.at < ttlFor(k, v.value),
      );
      live.sort((a, b) => b[1].at - a[1].at);

      const entries = Object.fromEntries(live.slice(0, PERSIST_MAX_ENTRIES));
      await chrome.storage.local.set({
        [STORAGE_KEY]: { entries, rateLimits: { ...rateLimitedUntilByFamily } },
      });
    } catch {
      // A failed cache write must not discard a successful response.
    }
  });
}

function schedulePersist(): void {
  if (!storageAvailable() || persistTimer !== null) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 500);
}

const inFlight = new Map<string, Promise<unknown>>();
const tails = new Map<string, Promise<void>>();

// The promise chain orders jobs in one tab. Web Locks extend that order across tabs.
export function exclusive<T>(lane: "rounds" | "cache", job: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    if (!navigator.locks?.request) return job();
    return navigator.locks.request(`prefire:${lane}`, job);
  };

  const result = (tails.get(lane) ?? Promise.resolve()).then(run);
  tails.set(
    lane,
    result.then(
      () => {},
      () => {},
    ),
  );
  return result;
}

export function fresh<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlFor(key, hit.value)) return hit.value as T;
  return undefined;
}

export async function cachedEntries<T>(prefix: string): Promise<Array<[string, T]>> {
  await hydrate();
  const entries: Array<[string, T]> = [];
  for (const key of cache.keys()) {
    if (!key.startsWith(prefix)) continue;
    const value = fresh<T>(key);
    if (value !== undefined) entries.push([key.slice(prefix.length), value]);
  }
  return entries;
}

export function remember(key: string, value: unknown): void {
  cache.set(key, { at: Date.now(), value });
  schedulePersist();
}

export function seedCache(key: string, value: unknown): void {
  if (!inFlight.has(key)) remember(key, value);
}

// A null return means the request failed. An empty list is a valid result.
export async function cached<T>(
  key: string,
  job: () => Promise<T>,
  shouldStore?: (value: NonNullable<T>) => boolean,
): Promise<T> {
  await hydrate();
  const hit = fresh<T>(key);
  if (hit !== undefined) return hit;
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;

  const request = job();
  inFlight.set(key, request);
  try {
    const value = await request;
    if (value != null && (!shouldStore || shouldStore(value))) remember(key, value);
    return value;
  } finally {
    inFlight.delete(key);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface AttemptResult {
  json: unknown | null;
  status: number | null;
  retryAfterMs: number | null;
}

function retryDelay(headers: Headers): number | null {
  // Some responses supply both a reset interval and a retry time. Honor the later one.
  const values = ["Retry-After", "ratelimit-retry-after", "ratelimit-reset"].map((name) => {
    const raw = headers.get(name);
    if (!raw) return 0;
    const ms = Number(raw) * 1000;
    if (Number.isFinite(ms)) return ms;
    return name === "Retry-After" ? Date.parse(raw) - Date.now() : 0;
  });

  const longest = Math.max(0, ...values.filter(Number.isFinite));
  return longest > 0 ? longest : null;
}

async function getJsonOnce(url: string, init?: RequestInit): Promise<AttemptResult> {
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    // A successful response can consume the last available request.
    if (res.ok && url.includes("/match-rounds?") && res.headers.get("ratelimit-remaining") === "0") {
      const ms = retryDelay(res.headers) ?? RATE_LIMIT_COOLDOWN_MS;
      await tripRateLimit("match-rounds", ms + 500);
    }
    if (!res.ok) {
      const retryAfterMs = res.status === 429 ? retryDelay(res.headers) : null;
      return { json: null, status: res.status, retryAfterMs };
    }
    return { json: (await res.json()) as unknown, status: res.status, retryAfterMs: null };
  } catch {
    return { json: null, status: null, retryAfterMs: null };
  }
}

export async function getJson(
  url: string,
  init?: RequestInit,
  rejected?: () => void,
): Promise<unknown | null> {
  const family = familyOf(url);
  for (const delay of ATTEMPT_DELAYS_MS) {
    if (delay) await sleep(delay);
    if (isRateLimited(family)) return null;

    lastRequestAtByFamily[family] = Date.now();
    const { json, status, retryAfterMs } = await getJsonOnce(url, init);
    if (json !== null) return json;
    if (status === 429) {
      await tripRateLimit(family, retryAfterMs);
      return null;
    }
    // Retry transport errors and 5xx responses only. Other failures belong to the caller.
    if (status !== null && status < 500) {
      rejected?.();
      return null;
    }
  }
  return null;
}
