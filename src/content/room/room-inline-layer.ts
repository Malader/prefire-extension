import { sendMessage, type FaceitMatchInfo } from "../../shared/messaging";
import {
  clearRoomInline,
  mountRoomInline,
  type InlinePlayer,
  type RoomInlineConfig,
} from "./room-inline";
import {
  fetchLastKnownElo,
  fetchPreviousSeasonRating,
  rateLimitRemaining,
  fetchLifetimeStatsBulk,
  cachedLifetimeStats,
  fetchMatchRounds,
  fetchSeasonEloTrack,
  fetchPlayerSeason,
  msUntilFamilyFree,
  SEASON_LOOKBACK_GAP_MS,
  fetchSeasons,
  fetchMatchV2Info,
  fetchPlayerTimeStats,
  fetchUserProfile,
  isRateLimited,
  type LifetimeStats,
  type MatchRound,
  type MatchV2Info,
  type PreviousSeasonRating,
  type TimeStatsMatch,
  type UserProfile,
} from "./faceit-internal-api";
import { computeRecentStats, computeStreak, type Streak } from "./recent-stats";
import { clearNickBadges, mountRegionFlag, mountStreakBadge } from "./nick-badges";
import { accountAgeDays, computeRecentForm, formHistory, type DatedMatch } from "./recent-form";
import {
  buildSeasonPeak,
  pickActiveSeason,
  rankedSeasonPeak,
  seasonStartMs,
  type SeasonPeak,
} from "./season-peak";
import type { RecentStats } from "./recent-stats";
import { hwmMapDisplay } from "./have-we-met-data";
import { loadLobbyEncounters } from "./have-we-met-loader";
import {
  clearHwmBadge,
  clearHwmUi,
  mountHwmBadge,
  type HwmStrings,
  type HwmSummary,
} from "./have-we-met-ui";
import { t } from "../../shared/i18n";
import { isVisible } from "./position-picker";
import {
  FACEIT_NICK_SELECTOR,
  FACEIT_ROW_SELECTOR,
  NON_ROSTER_CONTEXT_SELECTOR,
  PLAYER_LINK_SELECTOR,
  roomRoot,
} from "./faceit-selectors";

function isLiveFaceitHost(): boolean {
  const h = window.location.hostname.toLowerCase();
  return h === "faceit.com" || h.endsWith(".faceit.com");
}

function inSiteChrome(el: Element, root: ParentNode): boolean {
  const hit = el.closest(NON_ROSTER_CONTEXT_SELECTOR);
  if (hit === null) return false;
  if (hit === root) return false;
  if (root instanceof Element && hit.contains(root)) return false;
  return true;
}

export function nicknameFromPlayersHref(href: string): string | null {
  if (!href) return null;
  try {
    const u = new URL(href, window.location.origin);
    const m = u.pathname.match(/\/players\/([^/?#]+)/i);
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    const m = href.match(/\/players\/([^/?#]+)/i);
    try {
      return m ? decodeURIComponent(m[1]) : null;
    } catch {
      return m ? m[1] : null;
    }
  }
}

function playerLinkCount(node: ParentNode): number {
  return node.querySelectorAll(PLAYER_LINK_SELECTOR).length;
}

export function rosterCellForAnchor(anchor: HTMLElement): HTMLElement {
  let cell: HTMLElement = anchor;
  let parent = cell.parentElement;
  while (
    parent &&
    parent !== document.body &&
    parent.tagName !== "BODY" &&
    playerLinkCount(parent) === 1
  ) {
    cell = parent;
    parent = cell.parentElement;
  }
  if (cell.tagName === "A" && cell.parentElement) {
    return cell.parentElement;
  }
  return cell;
}

export function rosterCellForPlayer(
  player: Pick<InlinePlayer, "nickname">,
  root: ParentNode = roomRoot(),
): HTMLElement | null {
  const target = player.nickname.trim().toLowerCase();
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(FACEIT_NICK_SELECTOR))) {
    if ((el.textContent ?? "").trim().toLowerCase() !== target) continue;
    if (inSiteChrome(el, root)) continue;
    const row = el.closest<HTMLElement>(FACEIT_ROW_SELECTOR);
    if (row) return row;
  }
  if (isLiveFaceitHost()) return null;
  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>(PLAYER_LINK_SELECTOR))) {
    if (inSiteChrome(a, root)) continue;
    const nick = nicknameFromPlayersHref(a.getAttribute("href") ?? a.href);
    if (nick && nick.toLowerCase() === target) {
      return rosterCellForAnchor(a);
    }
  }
  return null;
}

export function nicknameAnchorWithin(row: HTMLElement, nickname: string): HTMLElement | null {
  const target = nickname.trim().toLowerCase();
  for (const el of Array.from(row.querySelectorAll<HTMLElement>(FACEIT_NICK_SELECTOR))) {
    if ((el.textContent ?? "").trim().toLowerCase() === target) return el;
  }
  for (const a of Array.from(row.querySelectorAll<HTMLAnchorElement>(PLAYER_LINK_SELECTOR))) {
    const nick = nicknameFromPlayersHref(a.getAttribute("href") ?? a.href);
    if (nick && nick.toLowerCase() === target) return a;
  }
  return null;
}

export interface RoomEnrich {
  stats: boolean;
  encounters: boolean;
  flags?: boolean;
  steamHours?: boolean;
  form?: boolean;
  accountAge?: boolean;
  seasonPeak?: boolean;
}

export interface RoomInlineLayerHandle {
  onSteamAccessGranted(): void;
  setEnrich(next: RoomEnrich): void;
  destroy(): void;
}

export interface RoomInlineLayerConfig {
  onMap?: (p: InlinePlayer) => void;
  onPlayers?: (players: InlinePlayer[]) => void;
  onMatch?: (match: FaceitMatchInfo) => void;
  enrich?: RoomEnrich;
}
const STATS_ROUNDS_LIMIT = 30;
const APPLY_FALLBACK_MS = 120;
const RESUME_POLL_MS = 5000;
const RESUME_DEADLINE_MS = 5 * 60 * 1000;
const MATCH_RETRY_DELAYS_MS = [1000, 5000, 15000];

interface Lifetime {
  matches: number | null;
  known: boolean;
}

function hasUsableHistory<T>(list: T[] | null, lifetime: Lifetime): list is T[] {
  if (list === null) return false;
  // Only trust an empty page after a successful lookup with no recorded matches.
  return list.length > 0 || (lifetime.known && !lifetime.matches);
}

function rosterFromMatchV2(info: MatchV2Info): InlinePlayer[] {
  const fromFaction = (faction: "faction1" | "faction2"): InlinePlayer[] =>
    info.factions[faction].flatMap((player_id) => {
      const nickname = info.nicknames[player_id];
      if (!nickname) return [];
      return [{ player_id, nickname, faction, level: null, avatar: null }];
    });

  return [...fromFaction("faction1"), ...fromFaction("faction2")];
}

function matchInfoFromMatchV2(
  matchId: string,
  info: MatchV2Info,
  roster: InlinePlayer[],
): FaceitMatchInfo {
  const faction = (key: "faction1" | "faction2"): FaceitMatchInfo["faction1"] => ({
    name: info.elo?.[key]?.name ?? "",
    roster: roster
      .filter((p) => p.faction === key)
      .map((p) => ({ player_id: p.player_id, nickname: p.nickname })),
  });
  return {
    match_id: matchId,
    faction1: faction("faction1"),
    faction2: faction("faction2"),
    maps: info.pickedMap ? [info.pickedMap] : [],
  };
}

export function mountRoomInlineLayer(
  matchId: string,
  config: RoomInlineLayerConfig,
): RoomInlineLayerHandle {
  let players: InlinePlayer[] = [];
  let destroyed = false;

  type HoursState =
    | {
        status: "loading" | "idle" | "noLink" | "profileError" | "unavailable" | "needsAccess";
      }
    | {
        status: "ok";
        hours: number;
        steamId64: string;
      };
  let steamGrantVersion = 0;
  const steamHoursOf = new Map<string, HoursState>();
  const profileOf = new Map<string, UserProfile>();
  const pendingProfiles = new Map<string, Promise<UserProfile | null>>();

  type AutomaticStage = "decapi" | "allowedSteam";
  const hourRetries = new Map<
    string,
    {
      stage: AutomaticStage;
      timer: number | null;
    }
  >();

  const transientAttempts = new Map<string, number>();
  let autoHoursActive = 0;
  const hiddenHoursRows = new Set<HTMLElement>();
  let watchingHiddenRows = false;
  let rafHandle: number | null = null;
  let timerHandle: number | null = null;
  const extras = new Map<
    string,
    {
      stats?: RecentStats | null;
      dated?: DatedMatch[] | null;
      truncated?: boolean;
    }
  >();

  let statsRoster = "";
  let statsGeneration = 0;
  const hwmSummaries = new Map<string, HwmSummary>();
  let hwmRequest: AbortController | null = null;
  let hwmRoster = "";
  const hwmStrings = (total: number): HwmStrings => ({
    ariaFor: t("hwm.ariaFor"),
    withLabel: t("hwm.with"),
    againstLabel: t("hwm.against"),
    totalLabel: t("hwm.matchesNoun", { n: total }),
    winRate: t("hwm.winRate"),
    now: t("hwm.now"),
    agoMin: t("hwm.agoMin"),
    agoHour: t("hwm.agoHour"),
    agoDay: t("hwm.agoDay"),
    agoWeek: t("hwm.agoWeek"),
    agoMonth: t("hwm.agoMonth"),
  });

  let passRoot: ParentNode | null = null;
  const inPass = <T>(fn: () => T): T => {
    const outer = passRoot;
    passRoot = outer ?? roomRoot();
    try {
      return fn();
    } finally {
      passRoot = outer;
    }
  };

  const previousRatings = new Map<string, PreviousSeasonRating | null>();
  let previousRatingPending = 0;
  let previousRatingRetry: number | undefined;
  const previousRating = (id: string): PreviousSeasonRating | null => {
    if (destroyed || !id) return null;
    if (previousRatings.has(id)) return previousRatings.get(id) ?? null;
    if (previousRatingPending >= 3 || previousRatingRetry !== undefined) return null;
    previousRatings.set(id, null);
    previousRatingPending++;
    void fetchPreviousSeasonRating(id).then((rating) => {
      if (destroyed) return;
      previousRatingPending--;
      previousRatings.set(id, rating);
      if (rating === null && isRateLimited("skills")) {
        previousRatings.delete(id);
        previousRatingRetry ??= window.setTimeout(
          () => {
            previousRatingRetry = undefined;
            schedule();
          },
          rateLimitRemaining("skills") + 50,
        );
      }
      schedule();
    });
    return null;
  };

  const cfg: RoomInlineConfig = {
    get previousRating() {
      return config.enrich?.stats && config.enrich.seasonPeak ? previousRating : undefined;
    },
    getRow: (p) => rosterCellForPlayer(p, passRoot ?? roomRoot()),
    getAnchor: (p, row) => nicknameAnchorWithin(row, p.nickname),
    onMap: config.onMap,
  };

  function linkedSteamAccount(player: InlinePlayer): string | undefined {
    const profile = profileOf.get(player.player_id);
    // A room may display an alias. Only attach a Steam profile when the visible nickname matches.
    if (profile?.nickname?.toLowerCase() !== player.nickname.toLowerCase()) return undefined;
    return profile.steamId64;
  }

  function roomProfile(playerId: string): Promise<UserProfile | null> {
    const known = profileOf.get(playerId);
    if (known) return Promise.resolve(known);
    const pending = pendingProfiles.get(playerId);
    if (pending) return pending;
    const request = fetchUserProfile(playerId)
      .then((profile) => {
        if (!destroyed && profile) {
          profileOf.set(playerId, profile);
          schedule();
        }
        return profile;
      })
      .finally(() => pendingProfiles.delete(playerId));
    pendingProfiles.set(playerId, request);
    return request;
  }

  function hoursRowVisible(player: InlinePlayer): boolean {
    const row = cfg.getRow(player);
    return !!row && !row.closest('[aria-hidden="true"]') && isVisible(row);
  }

  function clearHoursRetry(id: string): void {
    const job = hourRetries.get(id);
    if (job?.timer != null) window.clearTimeout(job.timer);
    hourRetries.delete(id);
  }

  function retryHours(id: string, stage: AutomaticStage, at: number): void {
    clearHoursRetry(id);

    const job = { stage, timer: null as number | null };
    job.timer = window.setTimeout(
      () => {
        job.timer = null;
        schedule();
      },
      Math.max(1000, at - Date.now()),
    );
    hourRetries.set(id, job);
  }

  function retryTransientHours(id: string, stage: AutomaticStage = "decapi"): void {
    const attempt = transientAttempts.get(id) ?? 0;
    const delay = [5000, 20000, 65000][attempt];
    if (delay === undefined) return;
    transientAttempts.set(id, attempt + 1);
    retryHours(id, stage, Date.now() + delay);
  }

  function resumeWithSteam(playerId: string): void {
    clearHoursRetry(playerId);
    hourRetries.set(playerId, { stage: "allowedSteam", timer: null });
  }

  function startVisibleHours(): void {
    hiddenHoursRows.clear();
    if (!config.enrich?.steamHours || !config.enrich.stats) return;
    for (const p of players) {
      if (autoHoursActive >= 3) break;
      const next = hourRetries.get(p.player_id);
      const state = steamHoursOf.get(p.player_id);
      const account = linkedSteamAccount(p);
      const newIdentity =
        account &&
        (state?.status === "noLink" ||
          state?.status === "profileError" ||
          (state?.status === "ok" && state.steamId64 !== account));
      if (next?.timer != null || (!next && state && state.status !== "idle" && !newIdentity)) continue;
      const row = cfg.getRow(p);
      if (!row) continue;
      if (row.closest('[aria-hidden="true"]') || !isVisible(row)) {
        hiddenHoursRows.add(row);
        continue;
      }
      void loadSteamHours(p.player_id, next?.stage ?? "decapi");
    }
  }

  async function loadSteamHours(playerId: string, stage: AutomaticStage): Promise<void> {
    if (destroyed || !config.enrich?.steamHours || !config.enrich.stats) return;
    const player = players.find((p) => p.player_id === playerId);
    if (!player || !hoursRowVisible(player)) return;
    clearHoursRetry(playerId);
    autoHoursActive++;

    const loading: HoursState = { status: "loading" };
    steamHoursOf.set(playerId, loading);
    schedule();

    // A new request for the same player owns a different loading object.
    const active = (): boolean => !destroyed && steamHoursOf.get(playerId) === loading;
    const finish = (state: HoursState): void => {
      if (active()) steamHoursOf.set(playerId, state);
    };

    const visibleAccount = (resume: AutomaticStage): string | undefined => {
      const current = players.find((p) => p.player_id === playerId);
      if (!current || !hoursRowVisible(current)) {
        hourRetries.set(playerId, { stage: resume, timer: null });
        finish({ status: "idle" });
        return undefined;
      }
      const account = linkedSteamAccount(current);
      if (!account) finish({ status: "noLink" });
      return account;
    };
    try {
      if (!linkedSteamAccount(player)) {
        const profile = await roomProfile(playerId);
        if (!active()) return;
        if (!profile && !linkedSteamAccount(player)) {
          finish({ status: "profileError" });
          retryTransientHours(playerId);
          return;
        }
      }
      const steamId64 = visibleAccount(stage);
      if (!steamId64) return;
      let primaryFailed = false;
      let primaryRetryAt: number | undefined;
      if (stage === "decapi") {
        const reply = await sendMessage({
          kind: "get_steam_hours",
          steamId64,
          source: "decapi",
        });
        if (!active()) return;
        const result = reply.ok ? reply.data : ({ status: "error" } as const);
        if (result.status === "rate_limited") primaryRetryAt = result.retryAt;
        if (result.status === "ok") {
          finish({ ...result, steamId64 });
          return;
        }
        primaryFailed = result.status === "error";

        const currentAccount = visibleAccount("allowedSteam");
        if (!currentAccount) return;
        if (currentAccount !== steamId64) {
          finish({ status: "idle" });
          return;
        }
      }
      const version = steamGrantVersion;
      const reply = await sendMessage({
        kind: "get_allowed_steam_hours",
        steamId64,
      });
      if (!active()) return;
      const result = reply.ok ? reply.data : ({ status: "error" } as const);
      if (result?.status === "ok") {
        finish({ ...result, steamId64 });
        return;
      }
      finish({ status: result === null ? "needsAccess" : "unavailable" });
      if (result === null && version !== steamGrantVersion) {
        resumeWithSteam(playerId);
      } else if (primaryRetryAt !== undefined) {
        const retryAt =
          result?.status === "rate_limited" ? Math.min(primaryRetryAt, result.retryAt) : primaryRetryAt;
        retryHours(playerId, "decapi", retryAt);
      } else if (result?.status === "rate_limited") {
        retryHours(playerId, "allowedSteam", result.retryAt);
      } else if (result?.status === "error") {
        retryTransientHours(playerId, "allowedSteam");
      } else if (!result && primaryFailed) {
        retryTransientHours(playerId);
      }
    } catch {
      if (!active()) return;
      finish({ status: linkedSteamAccount(player) ? "unavailable" : "profileError" });
      retryTransientHours(playerId);
    } finally {
      autoHoursActive--;
      schedule();
    }
  }

  const decorate = (p: InlinePlayer): InlinePlayer => {
    const extra = extras.get(p.player_id);
    const steamId64 =
      config.enrich?.stats && config.enrich.steamHours ? linkedSteamAccount(p) : undefined;
    const hours = steamHoursOf.get(p.player_id);
    const statsPending = (config.enrich?.stats ?? false) && extra?.stats === undefined;
    const now = Date.now();
    const activatedAt = wantsAccountAge() ? (profileOf.get(p.player_id)?.activatedAt ?? null) : null;
    return {
      ...p,
      stats: config.enrich?.stats ? extra?.stats : undefined,
      statsPending,
      steamId64,
      steamHours: hours?.status === "ok" && hours.steamId64 === steamId64 ? hours.hours : undefined,
      form:
        (config.enrich?.form ?? false)
          ? computeRecentForm(extra?.dated ?? null, now, extra?.truncated ?? false)
          : undefined,
      activatedAt,
      accountAgeDays: accountAgeDays(activatedAt, now),
      seasonPeak:
        (config.enrich?.seasonPeak ?? false) ? (seasonPeakOf.get(p.player_id) ?? null) : undefined,
      seasonPeakPending:
        (config.enrich?.seasonPeak ?? false) &&
        (config.enrich?.stats ?? false) &&
        !seasonPeaksSettled &&
        !seasonPeakOf.has(p.player_id),
    };
  };

  const loadEncounterMap = async (id: string): Promise<string> => {
    const info = await fetchMatchV2Info(id);
    return hwmMapDisplay(info?.pickedMap ?? "");
  };

  const applyHwmBadges = (): void => {
    if (!config.enrich?.encounters) return;
    for (const p of players) {
      const row = cfg.getRow(p);
      if (!row) continue;
      const summary = hwmSummaries.get(p.player_id);
      if (summary) {
        mountHwmBadge(row, p.nickname, summary, hwmStrings(summary.total), loadEncounterMap);
      } else {
        clearHwmBadge(row);
      }
    }
  };

  const stopEncounters = (): void => {
    hwmRequest?.abort();
    hwmRequest = null;
    hwmRoster = "";
    hwmSummaries.clear();
    clearHwmUi();
  };

  const startEncounters = (): void => {
    if (destroyed || !config.enrich?.encounters || !players.length) return;
    const ids = players.map((p) => p.player_id).sort();
    const key = ids.join(",");
    if (key === hwmRoster) return;
    if (hwmRequest) stopEncounters();
    hwmRoster = key;
    hwmRequest = new AbortController();

    const { signal } = hwmRequest;
    void loadLobbyEncounters(ids, signal, (id, summary) => {
      if (signal.aborted) return;
      hwmSummaries.set(id, summary);
      schedule();
    });
  };

  const wantsAccountAge = (): boolean =>
    (config.enrich?.accountAge ?? false) && (config.enrich?.stats ?? false);
  const seasonPeakOf = new Map<string, SeasonPeak>();
  let seasonRoster = "";
  let seasonPeaksGen = 0;
  let seasonPeaksSettled = false;
  const SEASON_PEAK_CHUNK = 5;
  const SEASON_PEAK_GAP_MS = 150;
  const SEASON_PEAK_LEADIN_MS = 2000;
  const SEASON_PEAK_RETRY_GAP_MS = 5000;
  const SEASON_PEAK_RETRY_MAX_MS = 60000;
  const SEASON_PEAK_DEADLINE_MS = 5 * 60 * 1000;
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const startSeasonPeaks = (roster: InlinePlayer[]): void => {
    if (!(config.enrich?.seasonPeak ?? false) || !(config.enrich?.stats ?? false)) return;
    if (destroyed || roster.length === 0) return;
    const ids = roster
      .map((p) => p.player_id)
      .sort()
      .join(",");
    if (ids === seasonRoster) return;
    seasonRoster = ids;

    const gen = ++seasonPeaksGen;
    void (async () => {
      await wait(SEASON_PEAK_LEADIN_MS);

      const deadline = Date.now() + SEASON_PEAK_DEADLINE_MS;
      let seasons = null;
      let passes = 0;
      let sent = 0;
      const wanted = (): boolean =>
        !destroyed &&
        gen === seasonPeaksGen &&
        (config.enrich?.seasonPeak ?? false) &&
        (config.enrich?.stats ?? false);
      while (wanted() && Date.now() < deadline) {
        const wasFree = !isRateLimited("match-rounds");
        seasons = await fetchSeasons();
        if (seasons && seasons.length > 0) break;
        seasons = null;
        passes++;
        if (wasFree) sent++;
        if (passes === 1 && !seasonPeaksSettled) {
          seasonPeaksSettled = true;
          schedule();
        }
        await wait(
          Math.min(SEASON_PEAK_RETRY_GAP_MS * 2 ** Math.max(0, sent - 1), SEASON_PEAK_RETRY_MAX_MS),
        );
      }
      if (destroyed) return;
      if (!wanted()) {
        if (!destroyed && gen === seasonPeaksGen) {
          seasonPeaksSettled = true;
          schedule();
        }
        return;
      }
      if (!seasons) {
        seasonPeaksSettled = true;
        schedule();
        return;
      }
      const active = pickActiveSeason(seasons);
      const from = active ? seasonStartMs(active) : null;
      if (!active || from === null) {
        seasonPeaksSettled = true;
        schedule();
        return;
      }
      const incomplete = new Set<string>();
      for (let i = 0; i < roster.length; i += SEASON_PEAK_CHUNK) {
        if (!wanted()) return;
        await Promise.allSettled(
          roster.slice(i, i + SEASON_PEAK_CHUNK).map(async (p) => {
            const track = await fetchSeasonEloTrack(p.player_id, from);
            if (!wanted() || !track) return;
            if (!track.complete) {
              if (track.seasonMatches > 0) incomplete.add(p.player_id);
              return;
            }
            const calibrating = track.points.length === 0 && track.seasonMatches > 0;
            const carried = calibrating ? await fetchLastKnownElo(p.player_id) : { point: null };
            if (!wanted()) return;
            const view = buildSeasonPeak({ track, carried, seasons });
            if (!view) return;
            seasonPeakOf.set(p.player_id, view);
            schedule();
          }),
        );
        if (i + SEASON_PEAK_CHUNK < roster.length) {
          await wait(SEASON_PEAK_GAP_MS);
        }
      }
      if (!wanted()) return;
      seasonPeaksSettled = true;
      schedule();
      for (const id of incomplete) {
        while (wanted() && Date.now() < deadline) {
          const delay = Math.max(
            msUntilFamilyFree("match-rounds", SEASON_LOOKBACK_GAP_MS),
            rateLimitRemaining("match-rounds"),
          );
          if (delay > 0) {
            await wait(Math.min(delay, deadline - Date.now()));
            continue;
          }
          const data = await fetchPlayerSeason(id, active.seasonId);
          if (!wanted()) return;
          if (!data && isRateLimited("match-rounds")) continue;
          if (data?.eloHistory && !data.isCalibrating) {
            const view = rankedSeasonPeak(data.eloHistory);
            if (view) {
              seasonPeakOf.set(id, view);
              schedule();
            }
          }
          break;
        }
        if (!wanted() || Date.now() >= deadline) break;
      }
    })();
  };

  const streakOf = new Map<string, Streak>();
  let countriesStarted = false;
  const COUNTRY_CHUNK_SIZE = 5;
  const COUNTRY_CHUNK_GAP_MS = 300;
  const COUNTRY_RETRY_GAP_MS = 20000;
  const COUNTRY_DEADLINE_MS = 5 * 60 * 1000;
  const startCountries = (roster: InlinePlayer[]): void => {
    const wantFlags = config.enrich?.flags ?? false;
    const wantAge = wantsAccountAge();
    if (!wantFlags && !wantAge) return;
    if (countriesStarted || destroyed || roster.length === 0) return;
    countriesStarted = true;
    void (async () => {
      const deadline = Date.now() + COUNTRY_DEADLINE_MS;
      while (!destroyed && Date.now() < deadline) {
        const missing = roster.filter((p) => !profileOf.has(p.player_id));
        if (missing.length === 0) return;
        for (let i = 0; i < missing.length; i += COUNTRY_CHUNK_SIZE) {
          await Promise.allSettled(
            missing.slice(i, i + COUNTRY_CHUNK_SIZE).map(async (p) => {
              const profile = await roomProfile(p.player_id);
              if (destroyed || profile === null) return;
              if (steamHoursOf.get(p.player_id)?.status === "profileError") {
                clearHoursRetry(p.player_id);
                steamHoursOf.delete(p.player_id);
              }
              if (profile.country || profile.activatedAt || profile.nickname) schedule();
            }),
          );
          if (destroyed) return;
          if (i + COUNTRY_CHUNK_SIZE < missing.length) {
            await new Promise((r) => setTimeout(r, COUNTRY_CHUNK_GAP_MS));
          }
        }
        await new Promise((r) => setTimeout(r, COUNTRY_RETRY_GAP_MS));
      }
    })();
  };

  const applyNickBadges = (list: InlinePlayer[] = players): void => {
    const wantFlags = config.enrich?.flags ?? false;
    for (const p of list) {
      const country = wantFlags ? profileOf.get(p.player_id)?.country : undefined;
      const streak = streakOf.get(p.player_id);
      if (!country && !streak) continue;
      const row = cfg.getRow(p);
      if (!row) continue;
      if (country) mountRegionFlag(row, p.nickname, country);
      if (streak) mountStreakBadge(row, p.nickname, streak);
    }
  };

  const apply = (): void => {
    if (destroyed || players.length === 0) return;
    inPass(() => {
      mountRoomInline(players.map(decorate), cfg);
      applyNickBadges();
      applyHwmBadges();
      startVisibleHours();

      const needsVisibilityWatch = hiddenHoursRows.size > 0;
      if (needsVisibilityWatch !== watchingHiddenRows) {
        watchingHiddenRows = needsVisibilityWatch;
        if (needsVisibilityWatch) {
          visibilityObserver.observe(document.body, {
            subtree: true,
            attributes: true,
            attributeFilter: ["hidden", "aria-hidden", "class", "style"],
          });
        } else visibilityObserver.disconnect();
      }
    });
  };

  const schedule = (): void => {
    if (destroyed || rafHandle !== null || timerHandle !== null) return;
    const run = (): void => {
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      if (timerHandle !== null) window.clearTimeout(timerHandle);
      rafHandle = null;
      timerHandle = null;
      apply();
    };
    // Hidden tabs can suspend animation frames. Whichever callback runs first cancels the other.
    rafHandle = window.requestAnimationFrame(run);
    timerHandle = window.setTimeout(run, APPLY_FALLBACK_MS);
  };

  const visibilityObserver = new MutationObserver((changes) => {
    if (changes.some((change) => [...hiddenHoursRows].some((row) => change.target.contains(row))))
      schedule();
  });

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-level", "data-calibration"],
  });

  const onResize = (): void => {
    if (hiddenHoursRows.size) schedule();
  };
  window.addEventListener("resize", onResize);

  const repaintPlayer = (p: InlinePlayer): void => {
    if (destroyed) return;
    const cur = players.find((x) => x.player_id === p.player_id) ?? p;
    inPass(() => {
      mountRoomInline([decorate(cur)], cfg);
      applyNickBadges([cur]);
    });
  };

  const startStatsEnrichment = (): void => {
    startEncounters();

    const wantStats = !!config.enrich?.stats;
    const wantForm = !!config.enrich?.form;
    if (destroyed || !players.length || (!wantStats && !wantForm)) return;
    const ids = players
      .map((p) => p.player_id)
      .sort()
      .join(",");
    if (ids === statsRoster) return;
    statsRoster = ids;

    // Ignore late responses if a settings change started a new pass over this roster.
    const generation = ++statsGeneration;
    const active = (): boolean => !destroyed && generation === statsGeneration;
    void (async () => {
      const roster = [...players];
      const roundsByPlayer = new Map<string, MatchRound[]>();
      const historyByPlayer = new Map<string, TimeStatsMatch[]>();
      const playersWithoutRecentStats = new Set<string>();
      const render = (p: InlinePlayer, lifetime: number | null): void => {
        const rounds = roundsByPlayer.get(p.player_id) ?? null;
        const streak = computeStreak(rounds);
        if (streak) streakOf.set(p.player_id, streak);
        const history = wantForm
          ? formHistory(rounds, historyByPlayer.get(p.player_id) ?? null, STATS_ROUNDS_LIMIT)
          : undefined;

        const stats = wantStats
          ? computeRecentStats(historyByPlayer.get(p.player_id) ?? null, rounds, lifetime)
          : undefined;

        const saved = totals?.get(p.player_id);
        if (
          stats &&
          !stats.sample &&
          playersWithoutRecentStats.has(p.player_id) &&
          saved?.matches &&
          (saved.winrate != null || saved.kd != null || saved.kills != null)
        ) {
          stats.scope = "career";
          stats.winrate = saved.winrate;
          stats.kd = saved.kd;
          stats.kills = saved.kills;
        }
        extras.set(p.player_id, {
          ...extras.get(p.player_id),
          ...(wantStats ? { stats } : {}),
          ...history,
        });
        repaintPlayer(p);
      };

      let totals: Map<string, LifetimeStats | null> | null = null;
      let bulkSucceeded = false;
      const lifetimeOf = (id: string): Lifetime => ({
        matches: totals?.get(id)?.matches ?? null,
        known: bulkSucceeded || !!totals?.has(id),
      });

      const loadTotals = async (): Promise<void> => {
        const ids = roster.map((p) => p.player_id);
        const bulk = await fetchLifetimeStatsBulk(matchId, ids);
        if (!active()) return;
        bulkSucceeded = bulk !== null;
        totals = bulk ?? cachedLifetimeStats(ids);
        for (const p of roster) {
          const lifetime = lifetimeOf(p.player_id);
          if (
            lifetime.matches !== null ||
            historyByPlayer.has(p.player_id) ||
            roundsByPlayer.has(p.player_id)
          ) {
            render(p, lifetime.matches);
          }
        }
      };

      const bulkReady = loadTotals();
      const pendingHistory = new Map<string, Promise<void>>();
      const loadHistory = (p: InlinePlayer): Promise<void> => {
        const id = p.player_id;
        const running = pendingHistory.get(id);
        if (running) return running;
        const withPeak = !!(config.enrich?.stats && config.enrich?.seasonPeak);
        const job = fetchPlayerTimeStats(id, STATS_ROUNDS_LIMIT, withPeak)
          .then((time) => {
            if (!active() || !time?.length) return;
            historyByPlayer.set(id, time);
            render(p, lifetimeOf(id).matches);
          })
          .finally(() => pendingHistory.delete(id));
        pendingHistory.set(id, job);
        return job;
      };
      if (wantStats && config.enrich?.seasonPeak) {
        for (const p of roster) void loadHistory(p);
      }
      const pending = new Set<InlinePlayer>();
      const attempts = new Map<string, number>();
      const loadPlayer = async (p: InlinePlayer): Promise<void> => {
        const id = p.player_id;
        let rejected = false;
        const rounds = await fetchMatchRounds(id, STATS_ROUNDS_LIMIT, active, () => {
          rejected = true;
        });
        if (!active()) return;
        if (rounds?.length === 0 && !totals) await bulkReady;
        if (!active()) return;
        const lifetime = lifetimeOf(id);
        if (hasUsableHistory(rounds, lifetime)) {
          roundsByPlayer.set(id, rounds);
          render(p, lifetime.matches);
          return;
        }
        if (!isRateLimited("match-rounds")) attempts.set(id, (attempts.get(id) ?? 0) + 1);
        if (!rejected && (attempts.get(id) ?? 0) < 3) pending.add(p);
        if (!historyByPlayer.has(id) && !isRateLimited("stats")) await loadHistory(p);
        if (active() && !pending.has(p) && !historyByPlayer.has(id)) {
          playersWithoutRecentStats.add(id);
          render(p, lifetimeOf(id).matches);
        }
      };

      // Alternate teams so both sides get visible results while later requests are queued.
      const first = roster.filter((p) => p.faction === "faction1");
      const second = roster.filter((p) => p.faction !== "faction1");
      const requestOrder: InlinePlayer[] = [];
      for (let i = 0; i < first.length || i < second.length; i++) {
        if (first[i]) requestOrder.push(first[i]);
        if (second[i]) requestOrder.push(second[i]);
      }
      await Promise.allSettled(requestOrder.map(loadPlayer));
      if (!active()) return;
      const deadline = Date.now() + RESUME_DEADLINE_MS;
      while (active() && pending.size && Date.now() < deadline) {
        const cooldown = isRateLimited("match-rounds");
        const delay = cooldown ? rateLimitRemaining("match-rounds") || RESUME_POLL_MS : RESUME_POLL_MS;
        await wait(Math.min(delay, deadline - Date.now()));
        if (!active() || Date.now() >= deadline) break;
        if (isRateLimited("match-rounds")) continue;
        const batch = [...pending];
        pending.clear();
        await Promise.allSettled(batch.map(loadPlayer));
      }
      if (!active()) return;
      for (const p of pending) {
        if (!historyByPlayer.has(p.player_id)) {
          playersWithoutRecentStats.add(p.player_id);
          render(p, lifetimeOf(p.player_id).matches);
        }
      }
    })();
  };

  let matchRetry: number | undefined;

  async function loadRoster(attempt = 0): Promise<void> {
    if (destroyed) return;
    const info = await fetchMatchV2Info(matchId).catch(() => null);
    if (destroyed) return;
    const roster = info ? rosterFromMatchV2(info) : [];
    if (!info || !roster.length) {
      const delay = MATCH_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) return;
      // An incomplete roster can become available later. Respect any longer server delay.
      matchRetry = window.setTimeout(
        () => void loadRoster(attempt + 1),
        Math.max(delay, rateLimitRemaining("match")),
      );
      return;
    }
    players = roster;
    config.onMatch?.(matchInfoFromMatchV2(matchId, info, players));
    config.onPlayers?.(players);
    apply();
    startStatsEnrichment();
    startCountries(players);
    startSeasonPeaks(players);
  }

  void loadRoster();
  return {
    onSteamAccessGranted(): void {
      if (destroyed || !config.enrich?.steamHours || !config.enrich.stats) return;
      steamGrantVersion++;
      for (const [id, state] of steamHoursOf) {
        if (state.status === "needsAccess") resumeWithSteam(id);
      }
      schedule();
    },
    setEnrich(next: RoomEnrich): void {
      if (destroyed) return;
      const prev = config.enrich ?? { stats: false, encounters: false };
      config.enrich = next;
      if (prev.encounters && !next.encounters) stopEncounters();
      if (!next.stats || !next.steamHours) {
        for (const id of hourRetries.keys()) {
          clearHoursRetry(id);
          steamHoursOf.delete(id);
        }
        transientAttempts.clear();
        for (const [id, state] of steamHoursOf) {
          if (state.status === "loading" || state.status === "needsAccess") {
            steamHoursOf.delete(id);
          }
        }
      }
      if ((next.stats && !prev.stats) || (next.form && !prev.form) || (!next.stats && !next.form)) {
        statsRoster = "";
        statsGeneration++;
      }
      if ((next.flags && !prev.flags) || (next.accountAge && !prev.accountAge)) {
        countriesStarted = false;
      }
      if (next.seasonPeak && next.stats && (!prev.seasonPeak || !prev.stats)) {
        seasonRoster = "";
        seasonPeaksSettled = false;
      }
      clearRoomInline();
      clearNickBadges();
      apply();
      startCountries(players);
      startSeasonPeaks(players);
      startStatsEnrichment();
    },
    destroy(): void {
      destroyed = true;
      visibilityObserver.disconnect();
      window.clearTimeout(previousRatingRetry);
      window.clearTimeout(matchRetry);
      window.removeEventListener("resize", onResize);
      for (const id of hourRetries.keys()) clearHoursRetry(id);
      if (rafHandle !== null) {
        window.cancelAnimationFrame(rafHandle);
        rafHandle = null;
      }
      if (timerHandle !== null) {
        window.clearTimeout(timerHandle);
        timerHandle = null;
      }
      observer.disconnect();
      clearRoomInline();
      stopEncounters();
      clearNickBadges();
    },
  };
}
