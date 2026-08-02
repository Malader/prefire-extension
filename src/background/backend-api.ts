import type {
  PlayerMapProfileResponse,
  PublicMapsListResponse,
} from "../shared/api-types";
import type { FaceitMatchInfo } from "../shared/messaging";
import {
  BACKEND_FALLBACK_URLS,
  DEFAULT_BACKEND_URL,
  SUPPORTED_PHASES,
} from "../shared/constants";

export interface FaceitPlayerLookup {
  player_id: string;
  nickname: string;
  avatar?: string;
  country?: string;
  level?: number;
  elo?: number;
  verified?: boolean;
}

function joinUrl(base: string, path: string): string {
  const trimmedBase = base.replace(/\/+$/, "");
  const trimmedPath = path.replace(/^\/+/, "");
  return `${trimmedBase}/${trimmedPath}`;
}

/** Default per-request timeout (ms). An abort surfaces as a normal fetch error,
 *  which the callers' existing catch blocks already degrade gracefully. */
const FETCH_TIMEOUT_MS = 8000;

// ─── Failover between backend origins ───
// A request that fails at the network level is retried against the origins in
// BACKEND_FALLBACK_URLS. Whichever origin answered is remembered for the rest
// of the browser session, so later requests go straight to it instead of
// waiting out the timeout on an unreachable one again. chrome.storage.session
// keeps that note across service-worker restarts and drops it when the browser
// closes, so every session probes the primary origin once.
const STICKY_BASE_STORAGE_KEY = "prefire.backendBase";

let stickyBase: string | null = null;
let stickyBaseLoad: Promise<void> | null = null;

function loadStickyBase(): Promise<void> {
  stickyBaseLoad ??= (async () => {
    try {
      const stored = await chrome.storage.session.get(STICKY_BASE_STORAGE_KEY);
      const value = stored?.[STICKY_BASE_STORAGE_KEY];
      if (typeof value === "string") stickyBase = value;
    } catch {
      // chrome.storage.session unavailable, sticky base stays in-memory only.
    }
  })();
  return stickyBaseLoad;
}

function rememberStickyBase(base: string): void {
  if (stickyBase === base) return;
  stickyBase = base;
  try {
    void chrome.storage.session.set({ [STICKY_BASE_STORAGE_KEY]: base });
  } catch {
    // In-memory only is fine.
  }
}

/** 520-527 mean a proxy in front of the backend answered but could not serve
 *  the request. Another origin may still work, so treat it as a network error. */
function isEdgeFailure(status: number): boolean {
  return status >= 520 && status <= 527;
}

/** Origins to try, the remembered one first. Fallbacks apply ONLY to the
 *  default origin: a Developer-zone override must fail loudly rather than
 *  quietly serving data from somewhere the developer did not point at. */
function candidateBases(backendUrl: string): string[] {
  if (backendUrl.replace(/\/+$/, "") !== DEFAULT_BACKEND_URL) {
    return [backendUrl];
  }
  const bases = [DEFAULT_BACKEND_URL, ...BACKEND_FALLBACK_URLS];
  if (stickyBase && stickyBase !== bases[0] && bases.includes(stickyBase)) {
    return [stickyBase, ...bases.filter((b) => b !== stickyBase)];
  }
  return bases;
}

/** GET `path` against the first origin that answers. Every exported call goes
 *  through here, so all of them share the same timeout and retry behaviour and
 *  there is exactly one place in the codebase that performs a network request. */
async function backendFetch(backendUrl: string, path: string): Promise<Response> {
  await loadStickyBase();
  let lastError: unknown = null;
  let edgeFailure: Response | null = null;
  for (const base of candidateBases(backendUrl)) {
    // The whole body is read inside the attempt, under the same timeout: a
    // connection can stall partway through the body, after a clean response
    // header, and a retry that only covered the handshake would hand the
    // caller a stalled body instead of trying the next origin. The buffered
    // bytes are re-wrapped in a fresh Response so callers keep the standard
    // .json() / .arrayBuffer() / .headers API.
    let res: Response;
    let body: ArrayBuffer;
    try {
      res = await fetch(joinUrl(base, path), {
        method: "GET",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      body = await res.arrayBuffer();
    } catch (err) {
      lastError = err;
      continue;
    }
    const buffered = new Response(body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
    if (isEdgeFailure(res.status)) {
      edgeFailure = buffered;
      continue;
    }
    rememberStickyBase(base);
    return buffered;
  }
  // Every origin failed: surface the proxy response if there was one (callers
  // turn its 5xx into a "service unavailable" message), else rethrow the last
  // network error.
  if (edgeFailure) return edgeFailure;
  throw lastError ?? new Error("backend unreachable");
}

export async function pingBackend(backendUrl: string): Promise<boolean> {
  try {
    const res = await backendFetch(backendUrl, "/health");
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Resolve a FACEIT nickname to a player via the backend's FACEIT proxy
 * (`GET /faceit/players`). The backend queries FACEIT with its own server key,
 * so no user-supplied token is involved. Returns null when the nickname does
 * not exist (HTTP 404).
 */
export async function resolvePlayerByNickname(
  backendUrl: string,
  nickname: string,
): Promise<FaceitPlayerLookup | null> {
  const res = await backendFetch(
    backendUrl,
    `/faceit/players?nickname=${encodeURIComponent(nickname)}`,
  );
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`player lookup failed: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as FaceitPlayerLookup;
}

/**
 * Fetch a FACEIT match room (rosters + picked maps), normalised by the
 * backend's FACEIT proxy (`GET /faceit/matches/{id}`). Returns null on 404.
 */
export async function getMatch(
  backendUrl: string,
  matchId: string,
): Promise<FaceitMatchInfo | null> {
  const res = await backendFetch(
    backendUrl,
    `/faceit/matches/${encodeURIComponent(matchId)}`,
  );
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new Error(`match lookup failed: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as FaceitMatchInfo;
}

export async function listMaps(backendUrl: string): Promise<PublicMapsListResponse> {
  const res = await backendFetch(backendUrl, "/maps");
  if (!res.ok) {
    throw new Error(`listMaps failed: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as PublicMapsListResponse;
}

export async function getPlayerProfile(
  backendUrl: string,
  player_id: string,
  map_name: string,
  phases?: readonly string[],
  includeGrids = true,
): Promise<PlayerMapProfileResponse> {
  const phaseList = phases && phases.length > 0 ? phases : SUPPORTED_PHASES;
  const params = new URLSearchParams({
    include_grids: includeGrids ? "true" : "false",
    phases: phaseList.join(","),
  });
  const res = await backendFetch(
    backendUrl,
    `/players/${encodeURIComponent(player_id)}/profiles/${encodeURIComponent(
      map_name,
    )}?${params.toString()}`,
  );
  // A known player and map always answer 200, and an empty profile arrives as
  // 200 with `profile_status: "empty"` rather than a 404. A 404 here therefore
  // means a genuinely unknown player, which callers surface as "no data".
  if (res.status === 404) {
    throw new Error("PROFILE_NOT_FOUND");
  }
  if (!res.ok) {
    throw new Error(`getPlayerProfile failed: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as PlayerMapProfileResponse;
}

/**
 * Fetch the radar PNG for a map and encode it as a data URL. MV3 service
 * workers cannot pass a Blob or ArrayBuffer cleanly to a content script over
 * sendMessage, so the bytes are handed back as a base64 data URL that the
 * content script can assign straight to Image.src.
 */
export async function fetchRadarImage(
  backendUrl: string,
  map_name: string,
): Promise<string> {
  const res = await backendFetch(
    backendUrl,
    `/maps/${encodeURIComponent(map_name)}/radar-image`,
  );
  if (!res.ok) {
    throw new Error(`radar fetch failed: ${res.status} ${res.statusText}`);
  }
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  // Build base64 from binary string in chunks to avoid call-stack blowups
  // on larger PNGs (apply with a single huge spread can throw).
  const CHUNK = 0x8000;
  let bin = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + CHUNK)),
    );
  }
  const contentType = res.headers.get("content-type") ?? "image/png";
  return `data:${contentType};base64,${btoa(bin)}`;
}
