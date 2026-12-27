import type { PingSource, ServerPingResult } from "../shared/server-ping";
import { probeHostForLocation } from "../shared/server-ping";

const HTTPS_SAMPLES = 4;
const GAME_SAMPLES = 3;
const HTTPS_TIMEOUT_MS = 4000;
const GAME_TIMEOUT_MS = 1500;
const MIN_PLAUSIBLE_MS = 0.5;
const DIRECT_REQUEST = { method: "GET", mode: "cors", redirect: "error" } satisfies RequestInit;
const REFERENCE_REQUEST = { method: "HEAD", mode: "no-cors" } satisfies RequestInit;
const CACHE_KEY = "prefire.pingCache.v1";
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 40;
const BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103,
  104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 138, 139, 143, 161, 179, 389, 427, 465, 512,
  513, 514, 515, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719,
  1720, 1723, 2049, 3659, 4045, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080,
]);

export interface GameServerAddress {
  ip: string;
  port: number;
}

export function isPublicIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const o = parts.map((p) => Number(p));
  if (o.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  if (!/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(ip)) return false;
  const [a, b] = o;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51) return false;
  if (a === 203 && b === 0) return false;
  if (a >= 224) return false;
  return true;
}

async function timeOneRequest(
  url: string,
  request: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{
  ms: number;
  resolved: boolean;
} | null> {
  if (signal?.aborted) return null;
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const started = performance.now();
  try {
    await fetch(url, {
      ...request,
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    return { ms: performance.now() - started, resolved: true };
  } catch {
    if (timedOut || signal?.aborted) return null;
    return { ms: performance.now() - started, resolved: false };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export async function probeHttpsRtt(host: string, signal?: AbortSignal): Promise<number | null> {
  const url = `https://${host}/`;
  // Leave connection setup out of the samples for the regional estimate.
  const warm = await timeOneRequest(url, REFERENCE_REQUEST, HTTPS_TIMEOUT_MS, signal);
  if (!warm?.resolved) return null;
  let best: number | null = null;
  for (let i = 0; i < HTTPS_SAMPLES; i++) {
    const s = await timeOneRequest(url, REFERENCE_REQUEST, HTTPS_TIMEOUT_MS, signal);
    if (!s?.resolved || s.ms < MIN_PLAUSIBLE_MS) continue;
    if (best === null || s.ms < best) best = s.ms;
  }
  return signal?.aborted ? null : best;
}

export async function probeGameServerRtt(
  ip: string,
  port: number,
  signal?: AbortSignal,
): Promise<number | null> {
  if (!isPublicIpv4(ip)) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (BLOCKED_PORTS.has(port)) return null;
  const url = `http://${ip}:${port}/`;
  let best: number | null = null;
  for (let i = 0; i < GAME_SAMPLES; i++) {
    const s = await timeOneRequest(url, DIRECT_REQUEST, GAME_TIMEOUT_MS, signal);
    if (!s) return signal?.aborted ? null : best;
    if (s.ms < MIN_PLAUSIBLE_MS) return null;
    // A game server can reject HTTP. Its failure timing is only a rough estimate of latency.
    const estimate = s.resolved ? s.ms : s.ms / 2;
    if (best === null || estimate < best) best = estimate;
  }
  return best;
}

interface CacheEntry {
  rttMs: number;
  source: PingSource;
  target: string;
  at: number;
}

async function readCache(): Promise<Record<string, CacheEntry>> {
  try {
    const stored = await chrome.storage.local.get(CACHE_KEY);
    const raw = stored[CACHE_KEY];
    return raw && typeof raw === "object" ? (raw as Record<string, CacheEntry>) : {};
  } catch {
    return {};
  }
}

let pendingCacheWrite = Promise.resolve();

async function writeCache(key: string, entry: CacheEntry): Promise<void> {
  try {
    const cache = await readCache();
    cache[key] = entry;

    const keys = Object.keys(cache);
    if (keys.length > CACHE_MAX_ENTRIES) {
      keys
        .sort((a, b) => (cache[a]?.at ?? 0) - (cache[b]?.at ?? 0))
        .slice(0, keys.length - CACHE_MAX_ENTRIES)
        .forEach((k) => delete cache[k]);
    }
    await chrome.storage.local.set({ [CACHE_KEY]: cache });
  } catch {}
}

export interface MeasurePingRequest {
  location?: string | null;
  server?: GameServerAddress | null;
}

export async function measureServerPing(
  req: MeasurePingRequest,
  signal?: AbortSignal,
): Promise<ServerPingResult | null> {
  const server = req.server;
  const host = probeHostForLocation(req.location);
  const cacheKey = server ? `s:${server.ip}:${server.port}` : host ? `r:${host}` : null;
  if (!cacheKey || signal?.aborted) return null;
  const cache = await readCache();
  if (signal?.aborted) return null;
  const hit = cache[cacheKey];
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { rttMs: hit.rttMs, source: hit.source, target: hit.target };
  }
  let result: ServerPingResult | null = null;
  if (server) {
    const direct = await probeGameServerRtt(server.ip, server.port, signal);
    if (direct !== null) {
      result = { rttMs: direct, source: "server", target: `${server.ip}:${server.port}` };
    }
  }
  if (!result && host) {
    const viaRegion = await probeHttpsRtt(host, signal);
    if (viaRegion !== null) result = { rttMs: viaRegion, source: "region", target: host };
  }
  if (!result || signal?.aborted) return null;
  // A regional estimate must never masquerade as a reading from the match server.
  const key = result.source === "server" ? cacheKey : `r:${result.target}`;
  const entry = { ...result, at: Date.now() };
  pendingCacheWrite = pendingCacheWrite.then(() => writeCache(key, entry));
  await pendingCacheWrite;
  return result;
}
