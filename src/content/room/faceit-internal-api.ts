/**
 * Client for FACEIT's own statistics endpoints, which are the only source of
 * per-match RWS and the ready-made `faceit_rating`. These endpoints are public
 * and unauthenticated: no API key, token or credential of any kind is involved,
 * and nothing about you is sent to them beyond the request itself.
 *
 * This is the one deliberate exception to the rule that all network calls live
 * in background/backend-api.ts. The endpoints are only reachable from a real
 * browser on a faceit.com page, so the requests have to be made from a content
 * script. They are covered by the `*.faceit.com` host permission the manifest
 * already declares.
 *
 * Requests run concurrently through a semaphore sized to one full roster, so a
 * lobby's stats arrive together. Lifetime counts ride a single bulk request for
 * the whole roster rather than one call per player.
 *
 * RATE-LIMIT DISCIPLINE. The request budget being spent here belongs to the
 * user's own FACEIT session, so exhausting it would break FACEIT's own pages
 * for them. Therefore:
 *   - a 429 is NEVER retried; it starts a global cooldown (the server's
 *     Retry-After, or 60s) during which every call in this module resolves to
 *     null immediately;
 *   - retries (2, with backoff) happen only for network failures, timeouts
 *     and 5xx;
 *   - any other 4xx gets a single attempt and no retry.
 * Results are cached in-module for CACHE_TTL_MS, so revisiting a room costs no
 * further requests. Every failure resolves to null: the room UI degrades to a
 * dash rather than breaking.
 */

const LOG = "[Prefire stats]";

const STATS_ORIGIN = "https://www.faceit.com";

const FETCH_TIMEOUT_MS = 8000;
/** Backoff between attempts, for TRANSIENT failures only, never for 429. */
const RETRY_DELAYS_MS = [1000, 3000];
/** One full roster (10) + the viewer's own history, one wave, no queueing. */
const MAX_CONCURRENT = 11;
// Thirty minutes: a player's stats only change once they have FINISHED a match,
// so a long TTL saves the session request budget shared with FACEIT itself
// while the user moves between lobbies.
const CACHE_TTL_MS = 30 * 60 * 1000;
/** Stand-down after a 429 when the server sends no Retry-After. FACEIT's own
 *  limiter refreshes in ~13s («Refreshing in 13s…»), 15s keeps the resume
 *  loop close behind it instead of holding dashes for a minute. */
const RATE_LIMIT_COOLDOWN_MS = 15_000;
const RATE_LIMIT_COOLDOWN_MAX_MS = 120_000;

// ── PER-ENDPOINT rate-limit cooldowns ──
// FACEIT's limits are per service: a 429 from match-rounds does NOT mean the
// stats or history services are exhausted. A single global cooldown used to
// silence the bulk lifetime request as well, even though it would happily have
// returned a full row for the whole roster in one call.
export type ApiFamily = "match-rounds" | "stats" | "history" | "session" | "match";

function familyOf(url: string): ApiFamily {
  if (url.includes("/api/statistics/v1/")) return "match-rounds";
  if (url.includes("/api/match-history/")) return "history";
  // match/v2 is a SEPARATE service with its own limit. Without this branch it
  // fell into the "stats" family and shared a cooldown with stats/v1, so a
  // single 429 from the bulk lifetime call also killed the average-ELO badges
  // and the display-name map, and without those, players who anonymise their
  // FACEIT nickname end up with no strip at all.
  if (url.includes("/api/match/v2/")) return "match";
  if (url.includes("/api/users/v1/")) return "session";
  return "stats";
}

const rateLimitedUntilByFamily: Record<ApiFamily, number> = {
  "match-rounds": 0,
  stats: 0,
  history: 0,
  session: 0,
  match: 0,
};

/** True while the given endpoint family stands down after a 429, callers
 *  should skip network sweeps for it (cache reads are always fine). */
export function isRateLimited(family: ApiFamily = "match-rounds"): boolean {
  return Date.now() < rateLimitedUntilByFamily[family];
}

function tripRateLimit(family: ApiFamily, retryAfterMs: number | null): void {
  const wait = Math.min(
    retryAfterMs ?? RATE_LIMIT_COOLDOWN_MS,
    RATE_LIMIT_COOLDOWN_MAX_MS,
  );
  rateLimitedUntilByFamily[family] = Math.max(
    rateLimitedUntilByFamily[family],
    Date.now() + wait,
  );
  console.info(
    `${LOG} FACEIT rate limit on ${family} — standing down for ` +
      `${Math.round(wait / 1000)}s (no retries: this budget is shared with ` +
      "the user's own FACEIT pages; other endpoints keep flowing)",
  );
  // The cooldown has to survive a reload IMMEDIATELY, not after a debounce: a
  // fresh page that does not know about it would run straight back into a limit
  // that was just exhausted.
  void persistNow();
}

// ── tiny semaphore: at most MAX_CONCURRENT requests in flight ──
let activeSlots = 0;
const slotWaiters: Array<() => void> = [];

async function withSlot<T>(job: () => Promise<T>): Promise<T> {
  if (activeSlots >= MAX_CONCURRENT) {
    await new Promise<void>((r) => slotWaiters.push(r));
  }
  activeSlots++;
  try {
    return await job();
  } finally {
    activeSlots--;
    slotWaiters.shift()?.();
  }
}

/** One map-round of a player's recent history (statistics/v1 match-rounds). */
export interface MatchRound {
  matchId: string;
  /** Map-round ordinal inside a BO3/BO5 (1 for BO1). */
  roundNumber: number;
  /** null = the payload's win flag was missing/unrecognized: the round still
   *  counts for kills/ADR, but never for win-dependent logic (winrate,
   *  teammate-vs-opponent inference). */
  win: boolean | null;
  kills: number;
  deaths: number;
  damage: number;
  roundsPlayed: number;
  /** Per-match K/D as FACEIT itself reports it (falls back to kills/deaths). */
  kd: number;
  /** Per-match K/R as FACEIT itself reports it (falls back to kills/rounds). */
  kr: number;
  /** Round Win Share, absent on old matches. */
  rws: number | null;
  /** FACEIT's own HLTV-like rating, absent on pre-Season-8 matches. */
  rating: number | null;
  /** The match's map ("de_mirage"). Feeds the map predictor from THIS same
   *  response, with no separate request. */
  map: string | null;
}

// ── response cache: in-module Map, hydrated from chrome.storage.local ──
// Persistence is what makes a page reload cheap. Reloading destroys module
// scope, and without a store every refresh would start a NEW wave of requests
// exactly when the session budget has already been spent by the first load.
// With the store, a refresh costs zero requests.
const cache = new Map<string, { at: number; value: unknown }>();

const STORAGE_KEY = "prefire.statsCache.v1";
/** The signed-in user's id changes ~never, cache it for a day. */
const SELF_TTL_MS = 24 * 60 * 60 * 1000;
/** Bound the persisted blob: newest N entries only (~10 rooms of players). */
const PERSIST_MAX_ENTRIES = 300;
/** An EMPTY list is cached for a minute rather than the full half hour. When
 *  FACEIT's own statistics service fails it answers 200 with an empty match
 *  list rather than an error, and filing that away on the normal shelf left the
 *  player's row as dashes for the whole lobby. It even survived a reload, since
 *  the store is persistent, and it blocked both the fallback and the resume
 *  loop. A minute is long enough not to hammer a genuinely empty history, and
 *  short enough that a failure never turns into "data". */
const EMPTY_CACHE_TTL_MS = 60 * 1000;

function ttlFor(key: string, value?: unknown): number {
  if (key === "self") return SELF_TTL_MS;
  return Array.isArray(value) && value.length === 0
    ? EMPTY_CACHE_TTL_MS
    : CACHE_TTL_MS;
}

/** Keys whose values are not JSON-serializable (a Map) are memory-only: after
 *  a reload they are re-requested, one request each, rather than hydrated into
 *  a broken `{}`, a Map loses both its contents and its methods through JSON.
 *
 *  "self" is deliberately not persisted either. A stored id for the signed-in
 *  player had no invalidation on account switch, so after signing in under a
 *  different name the "have we met" feature kept answering from the PREVIOUS
 *  account's history for another day, and kept fetching more of it. One
 *  `sessions/me` per room mount is an unnoticeable price for not showing
 *  knowingly wrong numbers. */
function isPersistable(key: string): boolean {
  return (
    key !== "self" &&
    !key.startsWith("lifetime-bulk:") &&
    !key.startsWith("self-maps:")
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

function hydrate(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    if (!storageAvailable()) return;
    try {
      const got = await chrome.storage.local.get(STORAGE_KEY);
      const blob = (got as Record<string, unknown>)?.[STORAGE_KEY] as
        | {
            entries?: Record<string, { at: number; value: unknown }>;
            rateLimits?: Partial<Record<ApiFamily, number>>;
          }
        | undefined;
      if (!blob || typeof blob !== "object") return;
      const now = Date.now();
      // Cooldowns survive a reload too, otherwise a fresh page would run into a
      // limit that was just exhausted.
      for (const family of Object.keys(rateLimitedUntilByFamily) as ApiFamily[]) {
        const until = blob.rateLimits?.[family];
        if (typeof until === "number" && until > now) {
          rateLimitedUntilByFamily[family] = Math.max(
            rateLimitedUntilByFamily[family],
            until,
          );
        }
      }
      for (const [k, v] of Object.entries(blob.entries ?? {})) {
        if (!v || typeof v.at !== "number") continue;
        // Skip keys that must never round-trip through JSON, including values
        // written BEFORE the key was excluded (a Map turns into {}).
        if (!isPersistable(k)) continue;
        if (now - v.at < ttlFor(k, v.value) && !cache.has(k)) cache.set(k, v);
      }
    } catch {
      /* storage unreadable, memory-only mode */
    }
  })();
  return hydratePromise;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

async function persistNow(): Promise<void> {
  if (!storageAvailable()) return;
  try {
    const now = Date.now();
    const live = [...cache.entries()].filter(
      ([k, v]) => isPersistable(k) && now - v.at < ttlFor(k, v.value),
    );
    live.sort((a, b) => b[1].at - a[1].at);
    const entries: Record<string, { at: number; value: unknown }> = {};
    for (const [k, v] of live.slice(0, PERSIST_MAX_ENTRIES)) entries[k] = v;
    await chrome.storage.local.set({
      [STORAGE_KEY]: { entries, rateLimits: { ...rateLimitedUntilByFamily } },
    });
  } catch {
    /* storage write failed, cache stays in-memory */
  }
}

function schedulePersist(): void {
  if (!storageAvailable() || persistTimer !== null) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 500);
}

/** Requests ALREADY in flight for a given key. The value cache only helps
 *  callers that arrive AFTER a response; two callers in the same tick both
 *  missed and sent two identical requests. This mattered most for match/v2,
 *  which is asked for in the same tick by both the average-ELO badges
 *  (room/index.ts) and the display-name map (room-inline-layer.ts), so EVERY
 *  room entry cost two identical authenticated requests out of the shared
 *  session budget. */
const inFlight = new Map<string, Promise<unknown>>();

async function cached<T>(key: string, job: () => Promise<T>): Promise<T> {
  await hydrate();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlFor(key, hit.value)) return hit.value as T;
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const started = (async () => {
    const value = await job();
    // Failures are NEVER cached: a rate-limited player would otherwise keep an
    // empty stats block for the whole TTL, while a later sweep can still fill
    // it. Repeat hammering is bounded by the cooldown and the caller's pacing.
    if (value !== null) {
      cache.set(key, { at: Date.now(), value });
      schedulePersist();
    }
    return value;
  })();
  inFlight.set(key, started as Promise<unknown>);
  try {
    return await started;
  } finally {
    inFlight.delete(key);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface AttemptResult {
  json: unknown | null;
  /** HTTP status of a non-ok response; null on network error/timeout. */
  status: number | null;
  /** Server-mandated stand-down (429 Retry-After). */
  retryAfterMs: number | null;
}

async function getJsonOnce(url: string, init?: RequestInit): Promise<AttemptResult> {
  try {
    const res = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      let retryAfterMs: number | null = null;
      if (res.status === 429) {
        const header = Number(res.headers?.get?.("Retry-After"));
        if (Number.isFinite(header) && header > 0) {
          retryAfterMs = Math.min(header * 1000, RATE_LIMIT_COOLDOWN_MAX_MS);
        }
      }
      return { json: null, status: res.status, retryAfterMs };
    }
    return { json: (await res.json()) as unknown, status: res.status, retryAfterMs: null };
  } catch {
    return { json: null, status: null, retryAfterMs: null };
  }
}

/**
 * GET with rate-limit discipline. Retries cover TRANSIENT failures only
 * (network error/timeout/5xx). A 429 aborts immediately and trips the global
 * cooldown, retrying against an exhausted budget is what breaks the user's
 * own FACEIT pages. Any other 4xx (403 WAF, 404) is definitive: one attempt.
 */
async function getJson(url: string, init?: RequestInit): Promise<unknown | null> {
  const family = familyOf(url);
  if (isRateLimited(family)) return null;
  let attempt = await getJsonOnce(url, init);
  for (const delayMs of RETRY_DELAYS_MS) {
    if (attempt.json !== null) return attempt.json;
    if (attempt.status === 429) {
      tripRateLimit(family, attempt.retryAfterMs);
      return null;
    }
    if (attempt.status !== null && attempt.status < 500) {
      console.info(`${LOG} request rejected (HTTP ${attempt.status}): ${url}`);
      return null;
    }
    await sleep(delayMs);
    if (isRateLimited(family)) return null;
    attempt = await getJsonOnce(url, init);
  }
  if (attempt.json === null) {
    if (attempt.status === 429) tripRateLimit(family, attempt.retryAfterMs);
    else console.info(`${LOG} request failed after retries: ${url}`);
  }
  return attempt.json;
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/**
 * The internal API wraps arrays inconsistently across versions
 * (payload.cs2.match_rounds / payload.match_rounds / bare array), unwrap
 * defensively rather than pinning one shape.
 */
function unwrapRounds(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const payload = (j.payload ?? j) as Record<string, unknown>;
  const cs2 = payload.cs2 as Record<string, unknown> | undefined;
  const candidates = [
    cs2?.match_rounds,
    cs2?.matchRounds,
    payload.match_rounds,
    payload.matchRounds,
  ];
  for (const c of candidates) if (Array.isArray(c)) return c;
  return null;
}

function parseRound(raw: unknown): MatchRound | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  // 5v5 only, filtered CLIENT-side: the server now answers 403 to any game-mode
  // parameter in the query, so the request is made without one and other modes
  // such as wingman are filtered out here.
  if (typeof r.game_mode === "string" && !r.game_mode.includes("5v5")) return null;
  const matchId = typeof r.match_id === "string" ? r.match_id : null;
  const kills = num(r.kills);
  const deaths = num(r.deaths);
  const rounds = num(r.rounds_played);
  if (!matchId || kills === null || deaths === null || rounds === null || rounds <= 0) {
    return null;
  }
  // win is tri-state on purpose: asserting "loss" from an unrecognized value
  // would flip teammate-vs-opponent inference in computeEncounters.
  const winRaw = r.win as unknown;
  const win =
    winRaw === true || winRaw === "true" || winRaw === 1 || winRaw === "1"
      ? true
      : winRaw === false || winRaw === "false" || winRaw === 0 || winRaw === "0"
        ? false
        : null;
  return {
    matchId,
    roundNumber: num(r.match_round_number) ?? 1,
    win,
    kills,
    deaths,
    damage: num(r.damage) ?? 0,
    roundsPlayed: rounds,
    map: typeof r.map === "string" && r.map ? r.map : null,
    // FACEIT ships per-match kd/kr itself; recompute only if a payload omits
    // them (deaths=0 means "kills", the same convention FACEIT uses).
    kd: num(r.kd) ?? (deaths > 0 ? kills / deaths : kills),
    kr: num(r.kr) ?? kills / rounds,
    rws: num(r.rws),
    rating: num(r.faceit_rating),
  };
}

/**
 * Recent map-rounds of a player, newest first (as served). Returns null when
 * the endpoint fails outright; an empty array means "no recent 5v5 matches".
 */
export function fetchMatchRounds(
  playerId: string,
  limit: number,
): Promise<MatchRound[] | null> {
  const id = encodeURIComponent(playerId);
  return cached(`rounds:${id}:${limit}`, () => withSlot(async () => {
    const json = await getJson(
      // Deliberately WITHOUT a mode parameter: the server answers 403 to
      // gameMode/game_mode. Non-5v5 matches are filtered out in parseRound
      // using each item's own game_mode field.
      `${STATS_ORIGIN}/api/statistics/v1/cs2/players/${id}/match-rounds?limit=${limit}`,
    );
    const arr = unwrapRounds(json);
    if (!arr) return null;
    return arr.map(parseRound).filter((r): r is MatchRound => r !== null);
  }));
}

/**
 * Lifetime aggregates from the internal stats payload: the values that can be
 * shown INSTANTLY, before the per-player match-rounds requests land.
 */
export interface LifetimeStats {
  /** Total CS2 matches (`m1`). */
  matches: number | null;
  /** Lifetime win rate %, rounded (`k6`). */
  winrate: number | null;
  /** Average kills per match, rounded (`k1`). */
  kills: number | null;
  /** Average K/D (`k5`). */
  kd: number | null;
}

function parseLifetimeBlock(raw: unknown): LifetimeStats | null {
  if (!raw || typeof raw !== "object") return null;
  const l = raw as Record<string, unknown>;
  const m1 = num(l.m1);
  const k6 = num(l.k6);
  const k1 = num(l.k1);
  const k5 = num(l.k5);
  if (m1 === null && k6 === null && k1 === null && k5 === null) return null;
  return {
    matches: m1 === null ? null : Math.round(m1),
    winrate: k6 === null ? null : Math.round(k6),
    kills: k1 === null ? null : Math.round(k1),
    kd: k5 === null ? null : Math.round(k5 * 100) / 100,
  };
}

/**
 * One player's lifetime aggregates. Prefer fetchLifetimeStatsBulk for a
 * roster, this per-player call is the fallback (and usually a cache hit
 * seeded by the bulk).
 */
export function fetchLifetimeStats(playerId: string): Promise<LifetimeStats | null> {
  const id = encodeURIComponent(playerId);
  return cached(`lifetime:${id}`, () => withSlot(async () => {
    const json = await getJson(
      `${STATS_ORIGIN}/api/stats/v1/stats/users/${id}/games/cs2`,
    );
    if (!json || typeof json !== "object") return null;
    const j = json as Record<string, unknown>;
    return parseLifetimeBlock(
      (j.payload as Record<string, unknown>)?.lifetime ?? j.lifetime,
    );
  }));
}

/**
 * Lifetime aggregates for a WHOLE roster in ONE request, through the bulk
 * endpoint `/api/stats/v1/stats/users/lifetime`. Ten per-player calls collapse
 * into one, which is what keeps the burst under FACEIT's session budget, and it
 * is the
 * FIRST request of the enrichment, so the row renders for the whole lobby at
 * once. Seeds the per-player cache. Null on failure; players absent from the
 * response map to null.
 */
export function fetchLifetimeStatsBulk(
  matchId: string,
  playerIds: string[],
): Promise<Map<string, LifetimeStats | null> | null> {
  return cached(`lifetime-bulk:${matchId}`, () => withSlot(async () => {
    const params = new URLSearchParams({ match_id: matchId, game: "cs2" });
    for (const id of playerIds) params.append("player_ids", id);
    const json = await getJson(
      `${STATS_ORIGIN}/api/stats/v1/stats/users/lifetime?${params.toString()}`,
    );
    if (!json || typeof json !== "object") return null;
    const j = json as Record<string, unknown>;
    const items = Array.isArray(json)
      ? (json as unknown[])
      : Array.isArray(j.payload)
        ? (j.payload as unknown[])
        : null;
    if (!items) return null;
    const byId = new Map<string, LifetimeStats | null>();
    for (const id of playerIds) byId.set(id, null);
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const it = item as Record<string, unknown>;
      const pid = (it._id as Record<string, unknown> | undefined)?.playerId;
      if (typeof pid !== "string") continue;
      const stats = parseLifetimeBlock(it);
      byId.set(pid, stats);
      // Seed the per-player cache: a sweep retry must not refetch what the
      // bulk already answered.
      if (stats !== null) {
        cache.set(`lifetime:${encodeURIComponent(pid)}`, { at: Date.now(), value: stats });
        schedulePersist();
      }
    }
    return byId;
  }));
}

/**
 * One match from the per-player stats payload. Everything except RWS and rating
 * comes from here: the win flag, kills, K/D, K/R and ADR. This service has its
 * OWN rate limit, so the row still fills in even while match-rounds is in
 * cooldown.
 */
export interface TimeStatsMatch {
  win: boolean | null;
  kills: number | null;
  kd: number | null;
  kr: number | null;
  adr: number | null;
  /** The match's map (e.g. "de_mirage"). Feeds the map predictor. */
  map: string | null;
}

function parseTimeStatsItem(raw: unknown): TimeStatsMatch | null {
  if (!raw || typeof raw !== "object") return null;
  const it = raw as Record<string, unknown>;
  const win = it.i10 === "1" || it.i10 === 1 ? true : it.i10 === "0" || it.i10 === 0 ? false : null;
  const parsed: TimeStatsMatch = {
    win,
    kills: num(it.i6),
    kd: num(it.c2),
    kr: num(it.c3),
    adr: num(it.c10),
    map: typeof it.i1 === "string" && it.i1 ? it.i1 : null,
  };
  if (
    parsed.win === null &&
    parsed.kills === null &&
    parsed.kd === null &&
    parsed.kr === null &&
    parsed.adr === null
  ) {
    return null;
  }
  return parsed;
}

/**
 * Recent per-match stats of a player (stats/time), newest first. Null when
 * the endpoint fails outright; an empty array = no recent 5v5 matches.
 */
export function fetchPlayerTimeStats(
  playerId: string,
  limit: number,
): Promise<TimeStatsMatch[] | null> {
  const id = encodeURIComponent(playerId);
  return cached(`time:${id}:${limit}`, () => withSlot(async () => {
    const json = await getJson(
      `${STATS_ORIGIN}/api/stats/v1/stats/time/users/${id}/games/cs2?size=${limit}&game_mode=5v5`,
    );
    const items = Array.isArray(json)
      ? (json as unknown[])
      : json && typeof json === "object" && Array.isArray((json as Record<string, unknown>).payload)
        ? ((json as Record<string, unknown>).payload as unknown[])
        : null;
    if (!items) return null;
    return items
      .map(parseTimeStatsItem)
      .filter((m): m is TimeStatsMatch => m !== null);
  }));
}

/** Per-faction average ELO of a room: the team name and the whole roster's ELO
 *  in one request, with no DOM scraping. This also works on the scoreboard
 *  page, where the roster with ELO is not on screen. */
export interface MatchTeamEloFaction {
  name: string;
  avg: number;
  known: number;
  size: number;
}

export interface MatchTeamElo {
  faction1: MatchTeamEloFaction | null;
  faction2: MatchTeamEloFaction | null;
}

/** Everything the room needs from match/v2, in one cached request: team ELO
 *  plus the nicknames as the PAGE renders them. A player who has enabled
 *  FACEIT's nickname anonymisation shows a pseudonym in the DOM, while the
 *  backend's API returns their real one, so such a player's card cannot be
 *  found by the real nickname. */
/** One map of the room's pool, for the predictor: the raw id, the visible name
 *  and the cover image the veto screen uses, which also feeds the settings
 *  cards. */
export interface MatchV2MapEntry {
  className: string;
  name: string;
  image?: string;
}

export interface MatchV2Info {
  elo: MatchTeamElo | null;
  /** player_id → the nickname as displayed. */
  nicknames: Record<string, string>;
  /** player_ids of both teams. Feed the map predictor's pooled win rate. */
  factions: { faction1: string[]; faction2: string[] };
  /** The room's map pool, read from the match tree (fallback: payload.maps). */
  mapPool: MatchV2MapEntry[];
}

function parseTeamEloFaction(raw: unknown): MatchTeamEloFaction | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const name = typeof t.name === "string" ? t.name : "";
  const roster = Array.isArray(t.roster) ? t.roster : [];
  const elos: number[] = [];
  for (const p of roster) {
    if (!p || typeof p !== "object") continue;
    const elo = num((p as Record<string, unknown>).elo);
    if (elo !== null && elo > 0) elos.push(elo);
  }
  if (elos.length === 0) return null;
  return {
    name,
    avg: Math.round(elos.reduce((s, e) => s + e, 0) / elos.length),
    known: elos.length,
    size: roster.length,
  };
}

function parseRosterIds(teams: Record<string, unknown>, key: string): string[] {
  const t = teams[key];
  if (!t || typeof t !== "object") return [];
  const roster = (t as Record<string, unknown>).roster;
  if (!Array.isArray(roster)) return [];
  const ids: string[] = [];
  for (const p of roster) {
    if (!p || typeof p !== "object") continue;
    const id = (p as Record<string, unknown>).id;
    if (typeof id === "string" && id) ids.push(id);
  }
  return ids;
}

/** The map pool, with a fallback to the flat maps[] list. */
function parseMapPool(payload: Record<string, unknown>): MatchV2MapEntry[] {
  const tree = (payload.matchCustom as Record<string, unknown> | undefined)?.tree as
    | Record<string, unknown>
    | undefined;
  const mapNode = (tree?.map as Record<string, unknown> | undefined)?.values as
    | Record<string, unknown>
    | undefined;
  const fromTree = mapNode?.value;
  const list = Array.isArray(fromTree) && fromTree.length > 0 ? fromTree : payload.maps;
  if (!Array.isArray(list)) return [];
  const out: MatchV2MapEntry[] = [];
  for (const m of list) {
    if (!m || typeof m !== "object") continue;
    const entry = m as Record<string, unknown>;
    const className = entry.class_name;
    const name = entry.name;
    if (typeof className === "string" && className && typeof name === "string" && name) {
      // Prefer the larger image: the settings card is around 250 CSS pixels
      // wide, and the small variant looks blurry at that size.
      const image = entry.image_lg ?? entry.image_sm;
      out.push({
        className,
        name,
        ...(typeof image === "string" && image ? { image } : {}),
      });
    }
  }
  return out;
}

function parseRosterNicknames(teams: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["faction1", "faction2"]) {
    const t = teams[key];
    if (!t || typeof t !== "object") continue;
    const roster = (t as Record<string, unknown>).roster;
    if (!Array.isArray(roster)) continue;
    for (const p of roster) {
      if (!p || typeof p !== "object") continue;
      const id = (p as Record<string, unknown>).id;
      const nickname = (p as Record<string, unknown>).nickname;
      if (typeof id === "string" && typeof nickname === "string" && nickname) {
        out[id] = nickname;
      }
    }
  }
  return out;
}

export function fetchMatchV2Info(matchId: string): Promise<MatchV2Info | null> {
  const id = encodeURIComponent(matchId);
  return cached(`matchv2:${id}`, () => withSlot(async () => {
    const json = await getJson(`${STATS_ORIGIN}/api/match/v2/match/${id}`, {
      credentials: "include",
    });
    if (!json || typeof json !== "object") return null;
    const payload = ((json as Record<string, unknown>).payload ?? json) as Record<
      string,
      unknown
    >;
    const teams = payload.teams as Record<string, unknown> | undefined;
    if (!teams) return null;
    const faction1 = parseTeamEloFaction(teams.faction1);
    const faction2 = parseTeamEloFaction(teams.faction2);
    return {
      elo: faction1 || faction2 ? { faction1, faction2 } : null,
      nicknames: parseRosterNicknames(teams),
      factions: {
        faction1: parseRosterIds(teams, "faction1"),
        faction2: parseRosterIds(teams, "faction2"),
      },
      mapPool: parseMapPool(payload),
    };
  }));
}

export async function fetchMatchTeamElo(matchId: string): Promise<MatchTeamElo | null> {
  return (await fetchMatchV2Info(matchId))?.elo ?? null;
}

/** The player's country as a lowercase ISO code. This is the source of the
 *  region flag on the card; the match roster does not carry countries. A valid
 *  response with no country is cached as an empty string (nulls are not cached,
 *  see cached()) so players who hide their region do not cause a repeated
 *  request on every pass. */
export function fetchUserCountry(playerId: string): Promise<string | null> {
  const id = encodeURIComponent(playerId);
  return cached(`country:${id}`, () => withSlot(async () => {
    const json = await getJson(`${STATS_ORIGIN}/api/users/v1/users/${id}`, {
      credentials: "include",
    });
    if (!json || typeof json !== "object") return null;
    const payload = (json as Record<string, unknown>).payload;
    if (!payload || typeof payload !== "object") return null;
    const country = (payload as Record<string, unknown>).country;
    return typeof country === "string" ? country.toLowerCase() : "";
  }));
}

/** One match of the viewer's own history. Rosters and the winner are enough to
 *  answer "have we met?" for a whole lobby with ONE request. */
export interface HistoryMatch {
  matchId: string;
  /** "cs2" | other game ids; empty when the payload omits it. */
  game: string;
  startedAt: string;
  finishedAt: string;
  /** "faction1" | "faction2" | faction id | "" for an unfinished match. */
  winner: string;
  teams: {
    faction1: { id: string; roster: Array<{ id: string; nickname: string }> };
    faction2: { id: string; roster: Array<{ id: string; nickname: string }> };
  } | null;
}

const HISTORY_WINDOW_MS = 3 * 365 * 24 * 60 * 60 * 1000;
const HISTORY_SIZE = 100;

/** ISO with the +0000 suffix the history endpoint expects ("+" URL-encoded). */
function historyStamp(t: number): string {
  return new Date(t).toISOString().replace(/\.\d+Z$/, "+0000");
}

function parseHistoryTeam(
  raw: unknown,
): { id: string; roster: Array<{ id: string; nickname: string }> } | null {
  if (!raw || typeof raw !== "object") return null;
  const t = raw as Record<string, unknown>;
  const id = typeof t.id === "string" ? t.id : "";
  const rosterRaw = Array.isArray(t.roster) ? t.roster : [];
  const roster: Array<{ id: string; nickname: string }> = [];
  for (const p of rosterRaw) {
    if (!p || typeof p !== "object") continue;
    const pr = p as Record<string, unknown>;
    const pid = pr.id ?? pr.playerId ?? pr.player_id ?? pr.guid;
    if (typeof pid === "string" && pid) {
      roster.push({ id: pid, nickname: typeof pr.nickname === "string" ? pr.nickname : "" });
    }
  }
  return { id, roster };
}

function parseHistoryMatch(raw: unknown): HistoryMatch | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const matchId = m.matchId ?? m.match_id;
  if (typeof matchId !== "string" || !matchId) return null;
  const str = (a: unknown, b?: unknown): string => {
    const v = a ?? b;
    if (typeof v === "string") return v;
    if (typeof v === "number") return String(v);
    return "";
  };
  const teamsRaw = m.teams as Record<string, unknown> | undefined;
  const faction1 = parseHistoryTeam(teamsRaw?.faction1);
  const faction2 = parseHistoryTeam(teamsRaw?.faction2);
  return {
    matchId,
    game: str(m.game, m.game_id),
    startedAt: str(m.startedAt, m.started_at),
    finishedAt: str(m.finishedAt, m.finished_at),
    winner: str(m.winner),
    teams: faction1 && faction2 ? { faction1, faction2 } : null,
  };
}

/**
 * The viewer's own match history WITH rosters and winners. One request covers
 * the whole lobby's "have we met?" question, over a three-year window. Returns
 * null on failure.
 */
export function fetchSelfMatchHistory(selfId: string): Promise<HistoryMatch[] | null> {
  const id = encodeURIComponent(selfId);
  return cached(`history:${id}`, () => withSlot(async () => {
    const now = Date.now();
    const from = encodeURIComponent(historyStamp(now - HISTORY_WINDOW_MS));
    const to = encodeURIComponent(historyStamp(now));
    const json = await getJson(
      `${STATS_ORIGIN}/api/match-history/v5/players/${id}/history?from=${from}&to=${to}&size=${HISTORY_SIZE}`,
    );
    if (!json || typeof json !== "object") return null;
    const j = json as Record<string, unknown>;
    const items = Array.isArray(j.payload)
      ? j.payload
      : Array.isArray(j.items)
        ? j.items
        : Array.isArray(json)
          ? (json as unknown[])
          : null;
    if (!items) return null;
    return items.map(parseHistoryMatch).filter((m): m is HistoryMatch => m !== null);
  }));
}

/**
 * Maps of the viewer's recent matches, used for the map names in the "have we
 * met" popover. Best-effort: on error the map is empty and the feature still
 * works. Returns matchId → raw map id (e.g. "de_mirage").
 */
export function fetchSelfMatchMaps(selfId: string): Promise<Map<string, string> | null> {
  const id = encodeURIComponent(selfId);
  return cached(`self-maps:${id}`, () => withSlot(async () => {
    const json = await getJson(
      `${STATS_ORIGIN}/api/stats/v1/stats/time/users/${id}/games/cs2?size=${HISTORY_SIZE}&game_mode=5v5`,
    );
    const items = Array.isArray(json)
      ? (json as unknown[])
      : json && typeof json === "object" && Array.isArray((json as Record<string, unknown>).payload)
        ? ((json as Record<string, unknown>).payload as unknown[])
        : null;
    if (!items) return null;
    const byMatch = new Map<string, string>();
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const it = item as Record<string, unknown>;
      const mid = it.matchId ?? it.match_id;
      const map = it.i1;
      if (typeof mid === "string" && typeof map === "string" && map) {
        byMatch.set(mid, map);
      }
    }
    return byMatch;
  }));
}

/**
 * The logged-in user's FACEIT player id (sessions/me with the page cookies).
 * Null when logged out / endpoint changed, encounter badges then stay hidden.
 */
export function fetchSelfPlayerId(): Promise<string | null> {
  return cached("self", () => withSlot(async () => {
    const json = await getJson(`${STATS_ORIGIN}/api/users/v1/sessions/me`, {
      credentials: "include",
    });
    if (!json || typeof json !== "object") return null;
    const j = json as Record<string, unknown>;
    const payload = (j.payload ?? j) as Record<string, unknown>;
    const id = payload.id ?? (payload.user as Record<string, unknown>)?.id;
    if (typeof id === "string" && id) return id;
    console.info(`${LOG} sessions/me returned no id — encounter badge off`);
    return null;
  }));
}

/** Test seam: drop the module cache + rate-limit cooldown and force a fresh
 *  storage hydration (unit tests only, simulates a page reload). */
export function __clearInternalApiCache(): void {
  cache.clear();
  inFlight.clear();
  for (const family of Object.keys(rateLimitedUntilByFamily) as ApiFamily[]) {
    rateLimitedUntilByFamily[family] = 0;
  }
  hydratePromise = null;
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
}
