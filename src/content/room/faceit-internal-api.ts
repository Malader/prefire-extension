import { isFaceitPlayerId } from "../../shared/steam-stats";
import { parseMoment } from "../../shared/rel-time";
import {
  num,
  parseLifetimeBlock,
  type LifetimeStats,
  STATS_TTL_MS as CACHE_TTL_MS,
} from "../../shared/faceit-stats";

import {
  ACTIVITY_KEY_PREFIX,
  SHARED_KEY_PREFIX,
  EMPTY_CACHE_TTL_MS,
  SEASONS_KEY,
  cached,
  cachedEntries,
  exclusive,
  fresh,
  getJson,
  isRateLimited,
  remember,
  seedCache,
  withSlot,
} from "./faceit-requests";

export { isRateLimited, msUntilFamilyFree, rateLimitRemaining } from "./faceit-requests";
export type { LifetimeStats } from "../../shared/faceit-stats";
const STATS_ORIGIN = "https://www.faceit.com";

export interface MatchRound {
  matchId: string;
  roundNumber: number;
  win: boolean | null;
  kills: number;
  deaths: number;
  damage: number;
  roundsPlayed: number;
  kd: number;
  kr: number;
  rws: number | null;
  rating: number | null;
  map: string | null;
  endTime: string | null;
}

function unwrapRounds(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const payload = (j.payload ?? j) as Record<string, unknown>;
  const cs2 = payload.cs2 as Record<string, unknown> | undefined;
  const candidates = [cs2?.match_rounds, cs2?.matchRounds, payload.match_rounds, payload.matchRounds];
  for (const c of candidates) if (Array.isArray(c)) return c;
  return null;
}

function parseRound(raw: unknown): MatchRound | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.game_mode === "string" && !r.game_mode.includes("5v5")) return null;
  const matchId = typeof r.match_id === "string" ? r.match_id : null;
  const kills = num(r.kills);
  const deaths = num(r.deaths);
  const rounds = num(r.rounds_played);
  if (!matchId || kills === null || deaths === null || rounds === null || rounds <= 0) {
    return null;
  }
  const winRaw = r.win;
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
    kd: num(r.kd) ?? (deaths > 0 ? kills / deaths : kills),
    kr: num(r.kr) ?? kills / rounds,
    rws: num(r.rws),
    rating: num(r.faceit_rating),
    endTime: typeof r.end_time === "string" && r.end_time ? r.end_time : null,
  };
}

export function fetchMatchRounds(
  playerId: string,
  limit: number,
  active: () => boolean = () => true,
  rejected?: () => void,
): Promise<MatchRound[] | null> {
  const id = encodeURIComponent(playerId);
  const key = `rounds:${id}:${limit}`;
  return cached(key, () =>
    exclusive("rounds", async () => {
      if (!active()) return null;
      // A different tab may have populated the cache while we waited for the lock.
      const shared = fresh<MatchRound[]>(key);
      if (shared) return shared;
      return withSlot(async () => {
        if (!active()) return null;
        const json = await getJson(
          `${STATS_ORIGIN}/api/statistics/v1/cs2/players/${id}/match-rounds?limit=${limit}`,
          undefined,
          rejected,
        );
        const arr = unwrapRounds(json);
        if (!arr) return null;
        return arr.map(parseRound).filter((r): r is MatchRound => r !== null);
      });
    }),
  );
}

export function cachedLifetimeStats(playerIds: string[]): Map<string, LifetimeStats> {
  const saved = new Map<string, LifetimeStats>();
  for (const id of playerIds) {
    const hit = fresh<LifetimeStats>(`lifetime:${encodeURIComponent(id)}`);
    if (hit && hit.matches !== null) saved.set(id, hit);
  }
  return saved;
}

export function fetchLifetimeStatsBulk(
  matchId: string,
  playerIds: string[],
): Promise<Map<string, LifetimeStats | null> | null> {
  const ids = [...new Set(playerIds)].sort();
  return cached(`lifetime-bulk:${matchId}:${ids.join(",")}`, () =>
    withSlot(async () => {
      const saved = cachedLifetimeStats(ids);
      if (ids.length && saved.size === ids.length) return saved;
      const params = new URLSearchParams({ match_id: matchId, game: "cs2" });
      for (const id of ids) params.append("player_ids", id);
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
      // Preserve missing players. A missing row is not evidence of zero matches.
      const byId = new Map<string, LifetimeStats | null>(ids.map((id) => [id, null]));
      for (const item of items) {
        if (!item || typeof item !== "object") continue;
        const it = item as Record<string, unknown>;
        const pid = (it._id as Record<string, unknown> | undefined)?.playerId;
        if (typeof pid !== "string" || !byId.has(pid)) continue;
        const stats = parseLifetimeBlock(it);
        byId.set(pid, stats);
        if (stats !== null) {
          remember(`lifetime:${encodeURIComponent(pid)}`, stats);
        }
      }
      return byId;
    }),
  );
}

export interface TimeStatsMatch {
  matchId: string;
  win: boolean | null;
  kills: number | null;
  kd: number | null;
  kr: number | null;
  adr: number | null;
  map: string | null;
  date: number | null;
}

function parseTimeStatsItem(raw: unknown): TimeStatsMatch | null {
  if (!raw || typeof raw !== "object") return null;
  const it = raw as Record<string, unknown>;
  const win = it.i10 === "1" || it.i10 === 1 ? true : it.i10 === "0" || it.i10 === 0 ? false : null;
  const parsed: TimeStatsMatch = {
    matchId: typeof it.matchId === "string" ? it.matchId : "",
    win,
    kills: num(it.i6),
    kd: num(it.c2),
    kr: num(it.c3),
    adr: num(it.c10),
    map: typeof it.i1 === "string" && it.i1 ? it.i1 : null,
    date: num(it.date),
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

export function fetchPlayerTimeStats(
  playerId: string,
  limit: number,
  preferSeasonWindow = false,
): Promise<TimeStatsMatch[] | null> {
  const id = encodeURIComponent(playerId);
  return cached(`time:${id}:${limit}`, async () => {
    if (limit === LOBBY_SAMPLE_SIZE && (preferSeasonWindow || pendingHistory.has(playerId))) {
      const history = await firstHistoryPage(playerId);
      if (history) return history.sample;
      if (isRateLimited("stats")) return null;
    }
    const items = await timeRows(playerId, limit);
    if (!items) return null;
    rememberEloPage(playerId, parseTimePage(items, limit));
    return parseTimeSample(items, limit);
  });
}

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

export interface MatchV2MapEntry {
  className: string;
  name: string;
  image?: string;
}

export interface MatchV2Info {
  elo: MatchTeamElo | null;
  nicknames: Record<string, string>;
  finishedSteamIds?: Record<string, string>;
  factions: {
    faction1: string[];
    faction2: string[];
  };
  mapPool: MatchV2MapEntry[];
  pickedMap: string;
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

function parsePickedMap(payload: Record<string, unknown>): string {
  const voting = payload.voting;
  if (!voting || typeof voting !== "object") return "";
  const map = (voting as Record<string, unknown>).map;
  if (!map || typeof map !== "object") return "";
  const pick = (map as Record<string, unknown>).pick;
  if (!Array.isArray(pick)) return "";
  const first = pick[0];
  return typeof first === "string" ? first : "";
}

function parseRosterIdentities(
  teams: Record<string, unknown>,
  finished: boolean,
): {
  nicknames: Record<string, string>;
  finishedSteamIds?: Record<string, string>;
} {
  const nicknames: Record<string, string> = {};
  const steamIds: Record<string, string> = {};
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
        nicknames[id] = nickname;

        const steam = (p as Record<string, unknown>).gameId;
        if (finished && typeof steam === "string" && /^\d{17}$/.test(steam)) steamIds[id] = steam;
      }
    }
  }
  return finished ? { nicknames, finishedSteamIds: steamIds } : { nicknames };
}

// A newly created room can have a map and team names before players appear.
// Let the map render, but leave the roster lookup eligible for a retry.
function hasRoster(match: MatchV2Info): boolean {
  return [...match.factions.faction1, ...match.factions.faction2].some((id) => !!match.nicknames[id]);
}

export function fetchMatchV2Info(matchId: string): Promise<MatchV2Info | null> {
  const id = encodeURIComponent(matchId);
  return cached(
    `matchv2:v3:${id}`,
    () =>
      withSlot(async () => {
        const json = await getJson(`${STATS_ORIGIN}/api/match/v2/match/${id}`, {
          credentials: "include",
        });
        if (!json || typeof json !== "object") return null;
        const payload = ((json as Record<string, unknown>).payload ?? json) as Record<string, unknown>;
        const teams = payload.teams as Record<string, unknown> | undefined;
        if (!teams) return null;
        const faction1 = parseTeamEloFaction(teams.faction1);
        const faction2 = parseTeamEloFaction(teams.faction2);
        return {
          elo: faction1 || faction2 ? { faction1, faction2 } : null,
          ...parseRosterIdentities(teams, payload.status === "FINISHED"),
          factions: {
            faction1: parseRosterIds(teams, "faction1"),
            faction2: parseRosterIds(teams, "faction2"),
          },
          mapPool: parseMapPool(payload),
          pickedMap: parsePickedMap(payload),
        };
      }),
    hasRoster,
  );
}

export async function fetchMatchTeamElo(matchId: string): Promise<MatchTeamElo | null> {
  return (await fetchMatchV2Info(matchId))?.elo ?? null;
}

export interface PreviousSeasonRating {
  elo: number;
  level: number | null;
}

export function fetchPreviousSeasonRating(playerId: string): Promise<PreviousSeasonRating | null> {
  const id = encodeURIComponent(playerId);
  return cached(`previous-season-rating:${id}`, () =>
    withSlot(async () => {
      const json = await getJson(`${STATS_ORIGIN}/api/skills/v4/user/${id}/game/cs2/summary`, {
        credentials: "include",
      });
      if (!json || typeof json !== "object") return null;
      const root = json as Record<string, unknown>;
      const data = (root.payload ?? root) as Record<string, unknown>;
      const last = data.lastSeason ?? data.last_season;
      if (!last || typeof last !== "object") return null;
      const season = last as Record<string, unknown>;
      const played = season.rankedMatchCount ?? season.ranked_match_count;
      if (played != null && !(Number(played) > 0)) return null;
      const elo = num(season.value);
      if (elo === null || !Number.isSafeInteger(elo) || elo <= 0) return null;
      const level = num(season.level);
      return {
        elo,
        level: level !== null && Number.isInteger(level) && level >= 1 && level <= 10 ? level : null,
      };
    }),
  );
}

export interface UserProfile {
  country: string;
  activatedAt: string | null;
  nickname?: string;
  steamId64?: string;
  avatar?: string;
  level?: number;
  elo?: number;
}

function linkedSteamId(payload: Record<string, unknown>): string | undefined {
  const { platforms, games } = payload as {
    platforms?: {
      steam?: {
        id64?: unknown;
      };
    };
    games?: {
      cs2?: {
        game_id?: unknown;
      };
    };
  };
  for (const id of [platforms?.steam?.id64, games?.cs2?.game_id]) {
    if (typeof id === "string" && /^\d{17}$/.test(id)) return id;
  }
  return undefined;
}

export function fetchUserProfile(playerId: string): Promise<UserProfile | null> {
  const id = encodeURIComponent(playerId);
  return cached(`user:v2:${id}`, () =>
    withSlot(async () => {
      const json = await getJson(`${STATS_ORIGIN}/api/users/v1/users/${id}`, {
        credentials: "include",
      });
      if (!json || typeof json !== "object") return null;
      const payload = (json as Record<string, unknown>).payload;
      if (!payload || typeof payload !== "object") return null;
      const p = payload as Record<string, unknown>;
      const country = p.country;
      const activated = p.activated_at ?? p.created_at;
      const { skill_level: level, faceit_elo: elo } =
        (
          p.games as
            | {
                cs2?: Record<string, unknown>;
              }
            | undefined
        )?.cs2 ?? {};
      return {
        country: typeof country === "string" ? country.toLowerCase() : "",
        activatedAt: typeof activated === "string" && activated ? activated : null,
        nickname: typeof p.nickname === "string" ? p.nickname : undefined,
        steamId64: linkedSteamId(p),
        avatar: typeof p.avatar === "string" ? p.avatar : undefined,
        level:
          typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= 10
            ? level
            : undefined,
        elo: typeof elo === "number" && Number.isSafeInteger(elo) && elo > 0 ? elo : undefined,
      };
    }),
  );
}

// A nickname alone can't disambiguate multiple cached accounts. In that case
// the profile header shows just the name from the page.
export async function cachedProfile(nickname: string) {
  const target = nickname.toLowerCase();
  const matches = [];
  for (const [player_id, profile] of await cachedEntries<UserProfile>("user:v2:")) {
    if (!isFaceitPlayerId(player_id) || typeof profile?.nickname !== "string") continue;
    if (profile.nickname.toLowerCase() !== target) continue;
    const { country, avatar, level, elo } = profile;
    matches.push({ nickname, player_id, country, avatar, level, elo });
  }
  return matches.length === 1 ? matches[0] : null;
}

interface HistoryTeam {
  id: string;
  roster: { id: string; nickname: string }[];
}

export interface HistoryMatch {
  matchId: string;
  game: string;
  startedAt: string;
  finishedAt: string;
  mapId?: string;
  winner: string;
  teams: { faction1: HistoryTeam; faction2: HistoryTeam } | null;
}

const HISTORY_WINDOW_MS = 3 * 365 * 24 * 60 * 60 * 1000;
const HISTORY_SIZE = 100;

function historyStamp(t: number): string {
  return new Date(t).toISOString().replace(/\.\d+Z$/, "+0000");
}

function parseHistoryTeam(raw: unknown): HistoryTeam | null {
  if (!raw || typeof raw !== "object") return null;
  const team = raw as Record<string, unknown>;
  const roster: HistoryTeam["roster"] = [];
  for (const player of Array.isArray(team.roster) ? team.roster : []) {
    if (!player || typeof player !== "object") continue;
    const id = player.id ?? player.playerId ?? player.player_id ?? player.guid;
    if (typeof id !== "string" || !id) continue;
    roster.push({ id, nickname: typeof player.nickname === "string" ? player.nickname : "" });
  }
  return { id: typeof team.id === "string" ? team.id : "", roster };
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
  const maps = m.mapIds ?? m.map_ids;
  return {
    matchId,
    game: str(m.game, m.game_id),
    startedAt: str(m.startedAt, m.started_at),
    finishedAt: str(m.finishedAt, m.finished_at),
    mapId: Array.isArray(maps) && typeof maps[0] === "string" ? maps[0] : undefined,
    winner: str(m.winner),
    teams: faction1 && faction2 ? { faction1, faction2 } : null,
  };
}

function historyItems(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  return Array.isArray(j.payload) ? j.payload : Array.isArray(j.items) ? j.items : null;
}

export function fetchSelfMatchHistory(selfId: string): Promise<HistoryMatch[] | null> {
  const id = encodeURIComponent(selfId);
  return cached(`history:${id}`, () =>
    withSlot(async () => {
      const now = Date.now();
      const from = encodeURIComponent(historyStamp(now - HISTORY_WINDOW_MS));
      const to = encodeURIComponent(historyStamp(now));
      const json = await getJson(
        `${STATS_ORIGIN}/api/match-history/v5/players/${id}/history?from=${from}&to=${to}&size=${HISTORY_SIZE}`,
      );
      const items = historyItems(json);
      if (!items) return null;
      return items.map(parseHistoryMatch).filter((m): m is HistoryMatch => m !== null);
    }),
  );
}

const SHARED_SIZE = 20;

export function fetchSharedMatches(selfId: string, otherId: string): Promise<HistoryMatch[] | null> {
  const id = encodeURIComponent(selfId);
  const other = encodeURIComponent(otherId);
  return cached(`${SHARED_KEY_PREFIX}${id}:${other}`, () =>
    withSlot(async () => {
      const now = Date.now();
      const from = encodeURIComponent(historyStamp(now - HISTORY_WINDOW_MS));
      const to = encodeURIComponent(historyStamp(now));
      const json = await getJson(
        `${STATS_ORIGIN}/api/match-history/v5/players/${id}/history` +
          `?from=${from}&to=${to}&size=${SHARED_SIZE}&hasPlayers=${other}`,
      );

      const items = historyItems(json);
      if (!items) return null;
      return items.map(parseHistoryMatch).filter((m): m is HistoryMatch => m !== null);
    }),
  );
}

export async function fetchLifetimeSharedMatches(
  selfId: string,
  otherId: string,
  signal?: AbortSignal,
): Promise<HistoryMatch[] | null> {
  if (!selfId || !otherId || selfId === otherId) return [];
  const id = encodeURIComponent(selfId);
  const other = encodeURIComponent(otherId);
  const seen = new Map<string, HistoryMatch>();
  let before = Date.now();
  while (!signal?.aborted) {
    const cursor = seen.size === 0 ? "latest" : String(before);
    const key = `${SHARED_KEY_PREFIX}lobby:${id}:${other}:${cursor}`;
    const page = await cached(key, () =>
      withSlot(async () => {
        const params = new URLSearchParams({
          from: historyStamp(0),
          to: historyStamp(before),
          size: String(HISTORY_SIZE),
          hasPlayers: otherId,
        });

        const json = await getJson(
          `${STATS_ORIGIN}/api/match-history/v5/players/${id}/history?${params}`,
        );
        const items = historyItems(json);
        if (!items) return null;
        const more = (json as { hasMore?: boolean }).hasMore;
        const hasMore = typeof more === "boolean" ? more : items.length >= HISTORY_SIZE;
        const matches: HistoryMatch[] = [];
        for (const raw of items) {
          const match = parseHistoryMatch(raw);
          if (!match?.teams) continue;
          const { faction1, faction2 } = match.teams;
          const has = (pid: string) =>
            faction1.roster.some((p) => p.id === pid) || faction2.roster.some((p) => p.id === pid);
          if (has(selfId) && has(otherId)) matches.push(match);
        }
        if (!matches.length && (items.length || hasMore)) return null;
        return { matches, hasMore };
      }),
    );
    if (!page || signal?.aborted) return null;
    const previousSize = seen.size;
    for (const match of page.matches) seen.set(match.matchId, match);
    if (!page.hasMore) return [...seen.values()];
    const times = page.matches
      .map((m) => parseMoment(m.finishedAt) ?? parseMoment(m.startedAt))
      .filter((time): time is number => time !== null && time > 0);

    // The cursor has second precision. Overlap one second and deduplicate by match ID
    // so games on the boundary survive. A repeated page means the history is incomplete.
    const next = Math.min(...times) + 1_000;
    if (seen.size === previousSize || next >= before) return null;
    before = next;
  }
  return null;
}

export function fetchSelfMatchMaps(selfId: string): Promise<Map<string, string> | null> {
  const id = encodeURIComponent(selfId);
  return cached(`self-maps:${id}`, () =>
    withSlot(async () => {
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
    }),
  );
}

export function fetchSelfPlayerId(): Promise<string | null> {
  return cached("self", () =>
    withSlot(async () => {
      const json = await getJson(`${STATS_ORIGIN}/api/users/v1/sessions/me`, {
        credentials: "include",
      });
      if (!json || typeof json !== "object") return null;
      const j = json as Record<string, unknown>;
      const payload = (j.payload ?? j) as Record<string, unknown>;
      const id = payload.id ?? (payload.user as Record<string, unknown>)?.id;
      if (typeof id === "string" && id) return id;
      return null;
    }),
  );
}

export interface ActivityRef {
  id: string;
  name: string;
  type: string;
  avatar: string;
}

export interface ActivityItem {
  id: string;
  type: string;
  version: number;
  recipient: ActivityRef | null;
  reference: ActivityRef | null;
  reason: string;
  ratingDelta: number | null;
  matchesPlayed: number | null;
  createdAt: number;
}
const ACTIVITY_LIMIT = 50;

function unwrapActivities(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  for (const c of [j.result, j.payload, j.items]) if (Array.isArray(c)) return c;
  return null;
}

function parseActivityRef(raw: unknown): ActivityRef | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id : "";
  if (!id) return null;
  return {
    id,
    name: typeof r.name === "string" ? r.name : "",
    type: typeof r.type === "string" ? r.type : "",
    avatar: typeof r.avatar === "string" ? r.avatar : "",
  };
}

function parseActivityItem(raw: unknown): ActivityItem | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const type = typeof a.type === "string" ? a.type : "";
  if (!type) return null;
  const createdAt = num(a.created_at ?? a.createdAt);
  if (createdAt === null || createdAt <= 0) return null;
  const data = (a.data && typeof a.data === "object" ? a.data : {}) as Record<string, unknown>;
  const reason = data.reason_type ?? data.reason;
  return {
    id: typeof a.id === "string" ? a.id : "",
    type,
    version: num(a.version) ?? 0,
    recipient: parseActivityRef(a.recipient),
    reference: parseActivityRef(a.reference),
    reason: typeof reason === "string" ? reason : "",
    ratingDelta: num(data.rating_delta),
    matchesPlayed: num(data.matches_played),
    createdAt,
  };
}

export function fetchActivityFeed(
  selfId: string,
  opts?: {
    limit?: number;
    beforeMs?: number;
  },
): Promise<ActivityItem[] | null> {
  const limit = opts?.limit ?? ACTIVITY_LIMIT;
  const before = opts?.beforeMs;
  const cursor =
    typeof before === "number" && Number.isFinite(before) && before > 0 ? Math.trunc(before) : null;
  const key = `${ACTIVITY_KEY_PREFIX}${encodeURIComponent(selfId)}:${limit}:${cursor ?? ""}`;
  return cached(key, () =>
    withSlot(async () => {
      const params = new URLSearchParams({
        recipient_id: selfId,
        recipient_type: "user",
        limit: String(limit),
      });
      if (cursor !== null) params.set("offset", `[lt]${cursor}`);
      const json = await getJson(`${STATS_ORIGIN}/api/activity/v1/activities?${params.toString()}`, {
        credentials: "include",
      });

      const items = unwrapActivities(json);
      if (!items) return null;
      return items.map(parseActivityItem).filter((a): a is ActivityItem => a !== null);
    }),
  );
}

export interface SeasonInfo {
  seasonId: string;
  number: number;
  active: boolean;
  from: string;
  to: string | null;
}

export interface PlayerSeasonElo {
  matches: number | null;
  isCalibrating: boolean;
  calibrationRequired: number | null;
  eloHistory: number[] | null;
}

function pick(raw: Record<string, unknown>, snake: string, camel: string): unknown {
  return raw[snake] ?? raw[camel];
}

function parseSeason(raw: unknown): SeasonInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const seasonId = pick(r, "season_id", "seasonId");
  const id = typeof seasonId === "string" && seasonId ? seasonId : null;
  const number = num(r.number);
  if (!id || number === null) return null;
  return {
    seasonId: id,
    number,
    active: r.active === true,
    from: typeof r.from === "string" ? r.from : "",
    to: typeof r.to === "string" ? r.to : null,
  };
}

export function fetchSeasons(): Promise<SeasonInfo[] | null> {
  return cached(SEASONS_KEY, () =>
    withSlot(async () => {
      const json = await getJson(`${STATS_ORIGIN}/api/statistics/v1/cs2/seasons`);
      if (!json || typeof json !== "object") return null;
      const payload = (json as Record<string, unknown>).payload;
      if (!payload || typeof payload !== "object") return null;
      const game = (payload as Record<string, unknown>).cs2;
      if (!game || typeof game !== "object") return null;
      const list = (game as Record<string, unknown>).seasons;
      if (!Array.isArray(list)) return null;
      const seasons = list
        .map(parseSeason)
        .filter((s): s is SeasonInfo => s !== null)
        .sort((a, b) => a.number - b.number);
      if (seasons.length === 0) return null;
      return seasons;
    }),
  );
}

export function fetchPlayerSeason(playerId: string, seasonId: string): Promise<PlayerSeasonElo | null> {
  const id = encodeURIComponent(playerId);
  const season = encodeURIComponent(seasonId);
  return cached(`season:${id}:${season}`, () =>
    withSlot(async () => {
      const json = await getJson(
        `${STATS_ORIGIN}/api/statistics/v1/cs2/players/${id}/seasons/${season}`,
      );
      if (!json || typeof json !== "object") return null;
      const payload = (json as Record<string, unknown>).payload;
      if (!payload || typeof payload !== "object") return null;
      const game = (payload as Record<string, unknown>).cs2;
      if (!game || typeof game !== "object") return null;
      const g = game as Record<string, unknown>;
      const statsRaw = pick(g, "extended_stats", "extendedStats");
      const matches =
        statsRaw && typeof statsRaw === "object"
          ? num((statsRaw as Record<string, unknown>).matches)
          : null;

      const historyRaw = pick(g, "elo_history", "eloHistory");
      const eloHistory = Array.isArray(historyRaw)
        ? historyRaw.map(num).filter((n): n is number => n !== null && n > 0)
        : null;
      return {
        matches,
        isCalibrating: pick(g, "is_calibrating", "isCalibrating") === true,
        calibrationRequired: num(pick(g, "calibration_matches_required", "calibrationMatchesRequired")),
        eloHistory,
      };
    }),
  );
}

export interface EloPoint {
  date: number;
  elo: number;
}
const ELO_TRACK_MAX_PAGES = 5;
const TIME_PAGE_SIZE = 100;
const LOBBY_SAMPLE_SIZE = 30;

interface TimePage {
  rows: {
    date: number;
    elo: number | null;
  }[];
  full: boolean;
  missingDates: boolean;
}

async function timeRows(playerId: string, size: number, before?: number): Promise<unknown[] | null> {
  const id = encodeURIComponent(playerId);
  const json = await withSlot(() =>
    getJson(
      `${STATS_ORIGIN}/api/stats/v1/stats/time/users/${id}/games/cs2` +
        `?size=${size}&game_mode=5v5` +
        (before === undefined ? "" : `&to=${before - 1}`),
    ),
  );
  return historyItems(json);
}

function parseTimePage(items: unknown[], size: number): TimePage {
  const rows: TimePage["rows"] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const date = num(row.date);
    if (date === null || date <= 0) continue;
    const elo = num(row.elo);
    rows.push({ date, elo: elo !== null && elo > 0 ? elo : null });
  }
  return { rows, full: items.length >= size, missingDates: rows.length !== items.length };
}

function parseTimeSample(items: unknown[], limit: number): TimeStatsMatch[] {
  return items
    .slice(0, limit)
    .map(parseTimeStatsItem)
    .filter((m): m is TimeStatsMatch => m !== null);
}

interface HistoryPage {
  page: TimePage;
  sample: TimeStatsMatch[];
}
const pendingHistory = new Map<string, Promise<HistoryPage | null>>();

// Season ELO and the lobby stats row can use different slices of the same first page.
function firstHistoryPage(playerId: string): Promise<HistoryPage | null> {
  const pending = pendingHistory.get(playerId);
  if (pending) return pending;
  const request = timeRows(playerId, TIME_PAGE_SIZE)
    .then((items) => {
      if (!items) return null;
      const page = parseTimePage(items, TIME_PAGE_SIZE);
      const sample = parseTimeSample(items, LOBBY_SAMPLE_SIZE);
      rememberEloPage(playerId, page);

      const key = `time:${encodeURIComponent(playerId)}:${LOBBY_SAMPLE_SIZE}`;
      if (sample.length) seedCache(key, sample);
      return { page, sample };
    })
    .finally(() => pendingHistory.delete(playerId));
  pendingHistory.set(playerId, request);
  return request;
}

const recentElo = new Map<string, { at: number; page: TimePage }>();

function rememberEloPage(playerId: string, page: TimePage): void {
  if (!page.rows.length || page.missingDates) return;
  const recent = recentEloPage(playerId);
  if (recent && recent.rows.length > page.rows.length && recent.rows[0].date >= page.rows[0].date)
    return;
  recentElo.set(playerId, { at: Date.now(), page });
}

function recentEloPage(playerId: string): TimePage | null {
  const hit = recentElo.get(playerId);
  if (!hit) return null;
  const { page } = hit;
  const ttl = page.rows[0].elo === null ? EMPTY_CACHE_TTL_MS : CACHE_TTL_MS;
  return Date.now() - hit.at < ttl ? page : null;
}

async function timePage(playerId: string, before?: number): Promise<TimePage | null> {
  if (before === undefined) return (await firstHistoryPage(playerId))?.page ?? null;
  const items = await timeRows(playerId, TIME_PAGE_SIZE, before);
  return items ? parseTimePage(items, TIME_PAGE_SIZE) : null;
}

function eloPointsOf(rows: TimePage["rows"]): EloPoint[] {
  return rows.filter((row): row is EloPoint => row.elo !== null);
}

export interface SeasonEloTrack {
  seasonMatches: number;
  points: EloPoint[];
  complete: boolean;
}

export function fetchSeasonEloTrack(
  playerId: string,
  seasonFromMs: number,
): Promise<SeasonEloTrack | null> {
  const key = `elotrack:${encodeURIComponent(playerId)}:${seasonFromMs}`;
  return cached(key, async () => {
    // Partial history can establish a lower bound for the peak, but only a
    // complete scan can confirm that no higher rating exists this season.
    const rows: TimePage["rows"] = [];
    const recent = recentEloPage(playerId);
    const covered =
      recent &&
      (!recent.full ||
        recent.rows.length === TIME_PAGE_SIZE ||
        recent.rows.some((r) => r.date <= seasonFromMs));

    let cursor: number | undefined;
    let complete = false;
    for (let i = 0; i < ELO_TRACK_MAX_PAGES; i++) {
      const page = i === 0 && covered ? recent : await timePage(playerId, cursor);
      if (!page) {
        if (rows.length === 0) return null;
        break;
      }
      if (page.missingDates) break;
      const before = cursor;
      if (before !== undefined && (!page.rows.length || page.rows.some((r) => r.date >= before))) break;
      rows.push(...page.rows.filter((r) => r.date >= seasonFromMs));

      const oldest = Math.min(...page.rows.map((r) => r.date));
      if (!page.full || oldest <= seasonFromMs) {
        complete = true;
        break;
      }
      cursor = oldest;
    }
    const points = eloPointsOf(rows).sort((a, b) => a.date - b.date);
    return { seasonMatches: rows.length, points, complete };
  });
}

export function fetchLastKnownElo(playerId: string): Promise<{
  point: EloPoint | null;
} | null> {
  return cached(`lastelo:${encodeURIComponent(playerId)}`, async () => {
    const recent = recentEloPage(playerId);
    const covered =
      recent &&
      (!recent.full || recent.rows.length === TIME_PAGE_SIZE || recent.rows.some((r) => r.elo !== null));

    let cursor: number | undefined;
    for (let i = 0; i < ELO_TRACK_MAX_PAGES; i++) {
      const page = i === 0 && covered ? recent : await timePage(playerId, cursor);
      if (page === null) return null;
      if (page.rows.length === 0) return null;
      const points = eloPointsOf(page.rows);
      if (points.length > 0) {
        return { point: points.reduce((best, p) => (p.date > best.date ? p : best)) };
      }
      if (!page.full) return { point: null };
      cursor = Math.min(...page.rows.map((r) => r.date));
    }
    return null;
  });
}

export const SEASON_LOOKBACK_GAP_MS = 10000;
