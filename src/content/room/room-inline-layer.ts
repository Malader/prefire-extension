// Orchestrates the Repeek-style inline layer on the LIVE FACEIT room page.
//
// Responsibilities:
//   - fetch the per-player inline data (FACEIT stats + our scout indicator)
//     for the match via the background service worker;
//   - bind each player to their roster row in the live DOM by their profile
//     link (/players/<nickname>), resilient to FACEIT's class-name churn;
//   - (re)inject the strips idempotently as the SPA roster (re)renders, driven
//     by a MutationObserver.
//
// The pure binding helpers (nicknameFromPlayersHref / rosterCellForAnchor) are
// exported so they can be unit-tested without a live page.

import { sendMessage, type FaceitMatchInfo } from "../../shared/messaging";
import {
  clearRoomInline,
  mountRoomInline,
  type InlinePlayer,
  type RoomInlineConfig,
} from "./room-inline";
import { INLINE_ATTR, INLINE_STATS_ATTR } from "../shared/injected-attrs";
import {
  fetchLifetimeStatsBulk,
  fetchMatchRounds,
  fetchMatchV2Info,
  fetchPlayerTimeStats,
  fetchSelfMatchHistory,
  fetchSelfMatchMaps,
  fetchSelfPlayerId,
  fetchUserCountry,
  isRateLimited,
  type LifetimeStats,
  type MatchRound,
  type TimeStatsMatch,
} from "./faceit-internal-api";
import { rememberMapArt } from "../../shared/map-art";
import { computeRecentStats, computeStreak, type Streak } from "./recent-stats";
import { clearNickBadges, mountRegionFlag, mountStreakBadge } from "./nick-badges";
import {
  buildHwmHistogram,
  hwmSummaryFor,
  type HwmHistogramEntry,
} from "./have-we-met-data";
import { clearHwmUi, mountHwmBadge, type HwmStrings } from "./have-we-met-ui";
import { t } from "../../shared/i18n";
// FACEIT match-room roster is rendered with styled-components: the player rows
// are plain DIVs (no profile <a> links). The human-readable class PREFIXES
// (Nickname__Name, ListContentPlayer__…) are stable across builds; only the
// trailing `sc-<hash>` / atomic classes change, so we match on the prefix.
// These selectors live in one place so the DOM-contract audit checks the very
// same strings prod binds to.
import {
  FACEIT_NICK_SELECTOR,
  FACEIT_ROW_SELECTOR,
  NON_ROSTER_CONTEXT_SELECTOR,
  PLAYER_LINK_SELECTOR,
} from "./faceit-selectors";

/** True when the script is running on a real faceit.com page, not in tests. */
function isLiveFaceitHost(): boolean {
  const h = window.location.hostname.toLowerCase();
  return h === "faceit.com" || h.endsWith(".faceit.com");
}

/** The match is inside the site's own chrome (header, menu, popover, search or
 *  chat), so it is not a roster. */
function inSiteChrome(el: Element): boolean {
  return el.closest(NON_ROSTER_CONTEXT_SELECTOR) !== null;
}

/**
 * Extract the nickname segment from a FACEIT profile href. Handles locale
 * prefixes, trailing path/query/hash, and percent-encoding.
 * `/en/players/SomePlayer/stats` → "SomePlayer".
 */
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

/**
 * From a player's profile anchor, climb to the outermost ancestor that still
 * contains exactly ONE player link, i.e. the player's own card/row. Stops
 * before reaching a container that holds several players (a team list).
 * Never returns an <a> (so the injected strip is not nested inside the link).
 */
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
    // Avoid nesting the strip (and its button) inside the navigation link.
    return cell.parentElement;
  }
  return cell;
}

/**
 * Locate the roster cell for a player. The primary strategy targets the FACEIT
 * match-room roster: nickname text inside a Nickname__Name node that lives in a
 * ListContentPlayer row. The profile-link fallback serves non-FACEIT surfaces
 * and tests only. Matches found in the site's own chrome (header, account menu,
 * popovers, search, chat) are NEVER bound, so the extension cannot attach
 * itself to unrelated parts of the page; see NON_ROSTER_CONTEXT_SELECTOR.
 * `root` scopes the search and defaults to the document.
 */
export function rosterCellForPlayer(
  player: Pick<InlinePlayer, "nickname">,
  root: ParentNode = document,
): HTMLElement | null {
  const target = player.nickname.trim().toLowerCase();

  // Primary: FACEIT styled-components roster. Scoping the climb to a
  // ListContentPlayer row also rejects nickname mentions elsewhere, such as in
  // chat. Matches inside the site's own chrome (a mini-profile in a popover, a
  // dropdown) are discarded even if FACEIT reuses roster classes there.
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(FACEIT_NICK_SELECTOR))) {
    if ((el.textContent ?? "").trim().toLowerCase() !== target) continue;
    if (inSiteChrome(el)) continue;
    const row = el.closest<HTMLElement>(FACEIT_ROW_SELECTOR);
    if (row) return row;
  }

  // Fallback: profile-link based, and ONLY off the live FACEIT site. The live
  // roster contains no /players/ links at all (pinned by the "link-less DIVs"
  // contract test), so on faceit.com such a link is always some other surface:
  // the account dropdown on a scoreboard page, search, or notifications. That
  // is exactly how a strip once ended up inside the account menu.
  if (isLiveFaceitHost()) return null;
  for (const a of Array.from(root.querySelectorAll<HTMLAnchorElement>(PLAYER_LINK_SELECTOR))) {
    if (inSiteChrome(a)) continue;
    const nick = nicknameFromPlayersHref(a.getAttribute("href") ?? a.href);
    if (nick && nick.toLowerCase() === target) {
      return rosterCellForAnchor(a);
    }
  }
  return null;
}

/**
 * Within an already-resolved roster row, find the node to insert the inline
 * chip AFTER, the player's nickname element (preferred) or their profile
 * link. Inserting next to the nickname keeps the chip inline with the name
 * instead of being appended to the card root (which FACEIT lays out at the top
 * of the card, overlapping the native stats). Returns null to fall back to
 * appending to the row.
 */
export function nicknameAnchorWithin(
  row: HTMLElement,
  nickname: string,
): HTMLElement | null {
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

export interface RoomInlineLayerHandle {
  /** Re-run injection against the current DOM (idempotent). */
  refresh(): void;
  destroy(): void;
}

export interface RoomInlineLayerConfig {
  /** Open the detailed scout panel for a player. */
  onDetails: (playerId: string) => void;
  /** Open the tactical map panel for a player. */
  onMap?: (p: InlinePlayer) => void;
  /** Fires once the match roster has been fetched (both teams, in order). */
  onPlayers?: (players: InlinePlayer[]) => void;
  /** Fires with the raw match info (picked maps etc.) from the fast phase-1 call. */
  onMatch?: (match: FaceitMatchInfo) => void;
  /**
   * Enrichment from FACEIT's own statistics endpoints (content-script side, see
   * faceit-internal-api.ts): `stats` adds the recent-form stats row to each
   * strip, `encounters` adds the "have we met?" chip. Both default to off; the
   * wiring passes the user's toggles in here.
   */
  enrich?: { stats: boolean; encounters: boolean; flags?: boolean };
  /**
   * Fires after every (re)injection pass. Piggyback point for companions that
   * must survive the same SPA re-renders (e.g. the team-ELO badges): the
   * layer's MutationObserver already drives re-injection, so companions don't
   * need an observer of their own.
   */
  onApplied?: () => void;
}

/**
 * Sample size for both the stats row and the encounter lookback. 30 is not a
 * product choice, FACEIT's WAF answers 403 to ANY other `limit` value (and to
 * any extra query param), verified live 2026-07-20. Do not "improve" it.
 */
const STATS_ROUNDS_LIMIT = 30;
/** rAF is frozen in background tabs; this timer guarantees the apply happens. */
const APPLY_FALLBACK_MS = 120;
/** Match-rounds go out in gentle chunks: a full-roster burst on top of the bulk
 *  call flirts with the session rate limit, and that limit is shared with the
 *  user's OWN pages. */
const ROUNDS_CHUNK_SIZE = 4;
const ROUNDS_CHUNK_GAP_MS = 350;
/** Resume polling while the module stands down after a 429, and the overall
 *  deadline after which missing rows are left as dashes for this mount. */
const RESUME_POLL_MS = 5000;
const RESUME_DEADLINE_MS = 5 * 60 * 1000;
/** Retries for phase 2, the scout profiles from the backend. On a slow link the
 *  tail of a batch can miss the service worker's timeout, and a single failure
 *  should not leave "no data" on screen until a reload. An empty list means the
 *  attempts are exhausted. */
const SCOUT_RETRY_DELAYS_MS = [5000, 15000];

const LOG = "[Prefire stats]";

/** What the bulk lifetime call knows about a player's played matches. `known`
 *  records whether the bulk call answered AT ALL: "answered, and the player is
 *  not in it" (a new account) and "did not answer" both give `matches: null`,
 *  but they carry very different weight as evidence. */
interface Lifetime {
  matches: number | null;
  known: boolean;
}

/**
 * Whether a source's response counts as an ANSWER, meaning it is safe to settle
 * on it.
 *
 * An empty list is valid on its own: a new account simply has no 5v5 played,
 * and the endpoints return 200 with an empty array for it. The trouble is that
 * a FACEIT statistics FAILURE looks exactly the same, because it answers with
 * emptiness rather than an error. A player with thousands of matches was then
 * left showing dashes: the empty array is truthy (not null), so the fallback to
 * the time-stats source never fired, the resume loop never picked the player
 * up, and the cache held that emptiness for half an hour and survived reloads.
 *
 * So emptiness is only accepted when it is CORROBORATED: the bulk call answered
 * and knows of no matches for this player. An empty history alongside played
 * matches is a contradiction, and an empty history while the bulk call stayed
 * silent is two unknowns in a row, which is not worth trusting: going to the
 * fallback and waiting in the resume queue is cheaper than being wrong.
 */
function usable<T>(list: T[] | null, lifetime: Lifetime): list is T[] {
  if (list === null) return false;
  return list.length > 0 || (lifetime.known && !lifetime.matches);
}

/**
 * Build a minimal roster (player_id, nickname, faction and level, with no stats
 * or scout data) from a match. This lets the inline strips, including their
 * buttons, be painted the moment the lightweight match call returns, instead of
 * waiting for the full per-player stats and scout batch.
 */
function rosterFromMatch(match: FaceitMatchInfo): InlinePlayer[] {
  const fromFaction = (
    faction: "faction1" | "faction2",
    roster: FaceitMatchInfo["faction1"]["roster"],
  ): InlinePlayer[] =>
    roster.map((p) => ({
      player_id: p.player_id,
      nickname: p.nickname,
      faction,
      level: p.level ?? null,
      avatar: p.avatar ?? null,
      scout: { agg: null, hasData: false },
    }));
  return [
    ...fromFaction("faction1", match.faction1.roster),
    ...fromFaction("faction2", match.faction2.roster),
  ];
}

/**
 * Mount the inline layer for a match, then keep the strips present as the roster
 * re-renders. Returns a handle to tear it down.
 *
 * Data loads in two phases so the buttons appear fast:
 *   1. a single lightweight match call (`get_match`) → roster only → paint the
 *      strips immediately, with the scout indicator showing no data yet;
 *   2. the full `get_inline_players` batch (FACEIT lifetime stats plus the
 *      scout profiles) → repaint with the real numbers.
 */
export function mountRoomInlineLayer(
  matchId: string,
  config: RoomInlineLayerConfig,
): RoomInlineLayerHandle {
  let players: InlinePlayer[] = [];
  let enriched = false;
  let destroyed = false;
  let rafHandle: number | null = null;
  let timerHandle: number | null = null;
  /** player_id → the nickname the PAGE renders on the card. For players who
   *  anonymise their nickname, the backend API returns their real one, which
   *  does not appear in the DOM at all; without this mapping their card would
   *  get no strip or stats whatsoever. */
  let displayNames: Map<string, string> | null = null;
  const withDisplayNames = (list: InlinePlayer[]): InlinePlayer[] => {
    if (!displayNames) return list;
    return list.map((p) => {
      const dn = displayNames!.get(p.player_id);
      return dn && dn !== p.nickname ? { ...p, nickname: dn } : p;
    });
  };
  /** Phase-3 stats per player_id, survives the phase-2 roster swap (phase 2
   *  replaces `players` wholesale, keyed data does not move). */
  const extras = new Map<string, Pick<InlinePlayer, "stats">>();
  let statsStarted = false;
  /** "Have we met?": one histogram built from the viewer's own history serves
   *  every card, and the badges re-mount on each apply pass, like the strips. */
  let hwmData: { selfId: string; histogram: Map<string, HwmHistogramEntry> } | null =
    null;

  /** `total` inflects the noun in the popover header ("1 match" / "12
   *  matches"), so the strings are built per player rather than once per pass. */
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

  const cfg: RoomInlineConfig = {
    getRow: (p) => rosterCellForPlayer(p),
    getAnchor: (p, row) => nicknameAnchorWithin(row, p.nickname),
    onDetails: config.onDetails,
    onMap: config.onMap,
  };

  const decorate = (p: InlinePlayer): InlinePlayer => {
    const extra = extras.get(p.player_id);
    // Until this player's numbers land, the row still reserves the block (a
    // dashed placeholder), the lobby must not visibly reflow player by
    // player as the data trickles in.
    const statsPending = (config.enrich?.stats ?? false) && extra?.stats === undefined;
    return { ...p, ...extra, statsPending };
  };

  const applyHwmBadges = (): void => {
    if (!hwmData) return;
    for (const p of players) {
      const summary = hwmSummaryFor(hwmData.selfId, p.player_id, hwmData.histogram);
      if (!summary) continue;
      const row = cfg.getRow(p);
      if (!row) continue;
      mountHwmBadge(row, p.nickname, summary, hwmStrings(summary.total));
    }
  };

  // ── Region flag and streak on the nickname line (nick-badges.ts) ──
  // Countries come from the users endpoint (persistently cached); the streak is
  // computed from the same match-rounds data that feeds the stats row.
  const countryOf = new Map<string, string>();
  const streakOf = new Map<string, Streak>();
  let countriesStarted = false;

  /** The users endpoint is called in gentle batches, with further waves for
   *  whatever is still missing: a room mounted WHILE that family is in cooldown
   *  (where the call returns null immediately) would otherwise stay without
   *  flags for the whole match. */
  const COUNTRY_CHUNK_SIZE = 5;
  const COUNTRY_CHUNK_GAP_MS = 300;
  const COUNTRY_RETRY_GAP_MS = 20_000;
  const COUNTRY_DEADLINE_MS = 5 * 60 * 1000;

  const startCountries = (roster: InlinePlayer[]): void => {
    if (!(config.enrich?.flags ?? false)) return; // the region-flag toggle
    if (countriesStarted || destroyed || roster.length === 0) return;
    countriesStarted = true;
    void (async () => {
      const deadline = Date.now() + COUNTRY_DEADLINE_MS;
      while (!destroyed && Date.now() < deadline) {
        // An empty string is a valid cached answer meaning "region hidden", so
        // it is not asked for again.
        const missing = roster.filter((p) => !countryOf.has(p.player_id));
        if (missing.length === 0) return;
        for (let i = 0; i < missing.length; i += COUNTRY_CHUNK_SIZE) {
          await Promise.allSettled(
            missing.slice(i, i + COUNTRY_CHUNK_SIZE).map(async (p) => {
              const c = await fetchUserCountry(p.player_id);
              if (destroyed || c === null) return;
              countryOf.set(p.player_id, c);
              if (c) schedule();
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
    for (const p of list) {
      const country = countryOf.get(p.player_id);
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
    mountRoomInline(players.map(decorate), cfg);
    applyHwmBadges();
    applyNickBadges();
    config.onApplied?.();
  };

  /**
   * Coalesce bursts of DOM mutations into one apply. rAF alone is not enough:
   * a background/occluded tab freezes it indefinitely, so the timer below is
   * the guaranteed floor, whichever fires first wins, the other is cancelled.
   */
  const schedule = (): void => {
    if (destroyed || rafHandle !== null || timerHandle !== null) return;
    const run = (): void => {
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      if (timerHandle !== null) window.clearTimeout(timerHandle);
      rafHandle = null;
      timerHandle = null;
      apply();
    };
    rafHandle = window.requestAnimationFrame(run);
    timerHandle = window.setTimeout(run, APPLY_FALLBACK_MS);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });

  /**
   * Re-inject one player's strip + stats block with fresh data. Removal and
   * re-mount happen SYNCHRONOUSLY in one step: deferring the re-mount to
   * schedule()'s rAF left the row empty for as long as the tab stayed in the
   * background (browsers freeze rAF there), the lobby then looked like the
   * feature simply never ran.
   */
  const repaintPlayer = (p: InlinePlayer): void => {
    if (destroyed) return;
    // Always go through the CURRENT roster entry: enrichment closures hold a
    // snapshot, and the nickname may since have been swapped for the displayed
    // one.
    const cur = players.find((x) => x.player_id === p.player_id) ?? p;
    const row = cfg.getRow(cur);
    if (!row) return;
    row.querySelector(`[${INLINE_ATTR}]`)?.remove();
    row.querySelector(`[${INLINE_STATS_ATTR}]`)?.remove();
    mountRoomInline([decorate(cur)], cfg);
    applyNickBadges([cur]);
    config.onApplied?.();
  };

  /**
   * Phase 3: per-player stats and encounter counts from FACEIT's own statistics
   * endpoints, ordered to be both fast and easy on the rate limit:
   *
   *   1. ONE bulk lifetime request for the whole roster, so the row renders for
   *     every player at once and immediately;
   *   2. per-player match-rounds in gentle chunks of ROUNDS_CHUNK_SIZE, each
   *      chunk upgrading its rows to the recent-form numbers and filling in
   *      K/R, ADR, RWS and rating;
   *   3. a 429 stands the whole module down (see faceit-internal-api.ts), and
   *      the resume loop below finishes the missing rows once the cooldown
   *      expires, rather than leaving dashes forever.
   *
   * Runs once per mount, whichever phase delivers the roster first. A refresh is
   * served from the persistent cache, costing no network at all.
   */
  const startStatsEnrichment = (): void => {
    const wantStats = config.enrich?.stats ?? false;
    const wantMet = config.enrich?.encounters ?? false;
    if (statsStarted || destroyed || (!wantStats && !wantMet)) return;
    statsStarted = true;
    void (async () => {
      const roster = [...players];
      let ok = 0;
      let partial = 0;
      const roundsOf = new Map<string, MatchRound[]>();
      const timeOf = new Map<string, TimeStatsMatch[]>();

      /** Recompute and repaint one player from whatever sources have landed so
       *  far. The sources are independent: stats/time gives win rate, kills,
       *  K/D, K/R and ADR, match-rounds gives RWS and rating, and the bulk call
       *  gives the total match count. Anything missing shows a dash until
       *  resume fills it in. */
      // Only reached below the `if (!wantStats) return` gate, so this runs only
      // when the stats row is enabled.
      const render = (p: InlinePlayer, lifetime: number | null): void => {
        // The streak comes from the same match-rounds data and appears with it.
        const rounds = roundsOf.get(p.player_id) ?? null;
        const streak = computeStreak(rounds);
        if (streak) streakOf.set(p.player_id, streak);
        const stats = computeRecentStats(timeOf.get(p.player_id) ?? null, rounds, lifetime);
        // A null here means the sources answered but the player HAS no data (a
        // new account with no 5v5 played: the endpoints return 200 with an empty
        // list). That is a TERMINAL state and has to be recorded: `stats: null`,
        // as opposed to undefined, clears the pending flag so the block stops
        // being a pulsing placeholder. Without recording it, such a card stayed
        // "loading" until the user left the lobby, with nothing to wait for.
        extras.set(p.player_id, { ...extras.get(p.player_id), stats });
        repaintPlayer(p);
      };

      // ── "Have we met?": ONE request for the viewer's own history (with
      // rosters and winners) plus the maps. The histogram serves every card in
      // the lobby, and the apply cycle mounts the badges.
      if (wantMet) {
        void (async () => {
          const selfId = await fetchSelfPlayerId();
          if (destroyed || !selfId) {
            if (!selfId) console.info(`${LOG} have-we-met off: viewer id unavailable`);
            return;
          }
          const [history, maps] = await Promise.all([
            fetchSelfMatchHistory(selfId),
            fetchSelfMatchMaps(selfId),
          ]);
          if (destroyed) return;
          if (!history) {
            console.info(`${LOG} have-we-met off: history unavailable`);
            return;
          }
          hwmData = { selfId, histogram: buildHwmHistogram(selfId, history, maps) };
          const hits = players.filter(
            (p) => hwmSummaryFor(selfId, p.player_id, hwmData!.histogram) !== null,
          ).length;
          console.info(
            `${LOG} have-we-met ready: ${history.length} matches indexed, ` +
              `${hits} of ${players.length} lobby players met before`,
          );
          schedule();
        })();
      }

      // Everything below serves ONLY the stats row. Without this early return,
      // switching the "player stats in the lobby" toggle off suppressed the
      // rendering alone: the per-player match-rounds requests, and their
      // five-minute resume loop, kept firing whenever "have we met?" was on, and
      // the result was thrown away in render(). In other words the advice in the
      // extension's own rate-limit notice, to switch some features off, did not
      // reduce the number of requests at all.
      // "Have we met?" is unaffected here: it is fed by the single history
      // request made above.
      if (!wantStats) return;

      // ── step 1: bulk lifetime, ONE request for the whole roster ──
      const bulkPromise: Promise<Map<string, LifetimeStats | null> | null> =
        fetchLifetimeStatsBulk(
          matchId,
          roster.map((p) => p.player_id),
        );
      const lifetimeOf = async (playerId: string): Promise<Lifetime> => {
        const bulk = await bulkPromise;
        return {
          matches: bulk?.get(playerId)?.matches ?? null,
          known: bulk !== null,
        };
      };
      void bulkPromise.then(async (bulk) => {
        if (destroyed || !bulk) return;
        // Fill in the total-matches cell for players already rendered.
        for (const p of roster) {
          if (timeOf.has(p.player_id) || roundsOf.has(p.player_id)) {
            render(p, bulk.get(p.player_id)?.matches ?? null);
          }
        }
      });

      // ── step 2: match-rounds, the primary source, in batches ──
      // stats/time is called ONLY when match-rounds is unavailable due to a
      // cooldown: that family feeds the widgets on FACEIT's own pages, and
      // hitting it constantly ate into the user's budget, to the point where
      // they saw "Too many requests" on their own profile.
      const needRounds: InlinePlayer[] = [];
      const loadPlayer = async (p: InlinePlayer): Promise<void> => {
        const rounds = await fetchMatchRounds(p.player_id, STATS_ROUNDS_LIMIT);
        if (destroyed) return;
        const lifetime = await lifetimeOf(p.player_id);
        if (destroyed) return;
        if (usable(rounds, lifetime)) {
          roundsOf.set(p.player_id, rounds);
          ok++;
          render(p, lifetime.matches);
          return;
        }
        needRounds.push(p);
        const time = await fetchPlayerTimeStats(p.player_id, STATS_ROUNDS_LIMIT);
        if (destroyed) return;
        if (usable(time, lifetime)) {
          timeOf.set(p.player_id, time);
          partial++;
          render(p, lifetime.matches);
        }
      };
      for (let i = 0; i < roster.length; i += ROUNDS_CHUNK_SIZE) {
        if (destroyed) return;
        await Promise.allSettled(roster.slice(i, i + ROUNDS_CHUNK_SIZE).map(loadPlayer));
        if (
          i + ROUNDS_CHUNK_SIZE < roster.length &&
          !(isRateLimited("match-rounds") && isRateLimited("stats"))
        ) {
          await new Promise((r) => setTimeout(r, ROUNDS_CHUNK_GAP_MS));
        }
      }
      if (destroyed) return;

      // Live-diagnosable summary: the numbers explain a missing row without a
      // debugger (fetch failures vs empty histories vs a rate-limit stand-down).
      console.info(
        `${LOG} first pass: full ${ok}, partial ${partial}, ` +
          `pending rounds ${needRounds.length}` +
          (isRateLimited("match-rounds") ? " [match-rounds cooling down]" : "") +
          (isRateLimited("stats") ? " [stats cooling down]" : ""),
      );

      // ── step 3: resume, collect match-rounds for the players that were
      // skipped, as soon as the family leaves its cooldown. Until then they show
      // the stats/time fallback, which covers everything except RWS and rating.
      const deadline = Date.now() + RESUME_DEADLINE_MS;
      while (!destroyed && needRounds.length > 0 && Date.now() < deadline) {
        if (isRateLimited("match-rounds")) {
          await new Promise((r) => setTimeout(r, RESUME_POLL_MS));
          continue;
        }
        const batch = needRounds.splice(0, ROUNDS_CHUNK_SIZE);
        let progressed = false;
        await Promise.allSettled(
          batch.map(async (p) => {
            const rounds = await fetchMatchRounds(p.player_id, STATS_ROUNDS_LIMIT);
            if (destroyed) return;
            const lifetime = await lifetimeOf(p.player_id);
            if (destroyed) return;
            if (!usable(rounds, lifetime)) {
              needRounds.push(p);
              // This player has NO source at all (the first pass failed on
              // both). Until match-rounds is available, fetch at least the
              // fallback, so the row is not left as dashes for the whole
              // cooldown.
              if (!timeOf.has(p.player_id) && !isRateLimited("stats")) {
                const time = await fetchPlayerTimeStats(p.player_id, STATS_ROUNDS_LIMIT);
                if (destroyed || !usable(time, lifetime)) return;
                timeOf.set(p.player_id, time);
                progressed = true;
                render(p, lifetime.matches);
              }
              return;
            }
            progressed = true;
            roundsOf.set(p.player_id, rounds);
            render(p, lifetime.matches);
          }),
        );
        if (destroyed) return;
        // In cooldown, or after a persistent failure, wait; on success, just a
        // short pause between batches.
        await new Promise((r) =>
          setTimeout(r, progressed ? ROUNDS_CHUNK_GAP_MS : RESUME_POLL_MS),
        );
      }
      if (destroyed) return;
      if (needRounds.length === 0) {
        console.info(`${LOG} resume finished: all rows fully loaded`);
        return;
      }
      // The deadline passed and the sources never answered. The row has to STOP
      // looking like it is loading: a placeholder pulsing until the user leaves
      // the lobby reads as "the extension is broken", while a dash reads as
      // "FACEIT did not give us this". Players whose fallback did arrive are
      // untouched, since they have a source and were only queued for the
      // remaining metrics.
      const stuck = needRounds.filter(
        (p) => !roundsOf.has(p.player_id) && !timeOf.has(p.player_id),
      );
      console.info(
        `${LOG} resume gave up: ${needRounds.length} row(s) still without ` +
          `match-rounds, ${stuck.length} of them without any source`,
      );
      for (const p of stuck) render(p, (await lifetimeOf(p.player_id)).matches);
    })();
  };

  // Displayed nicknames from match/v2 (a cached request, shared with the
  // average-ELO badges). They arrive lazily and remap the roster already
  // received, so the cards of players who anonymise their nickname are found
  // from the next apply pass on.
  void fetchMatchV2Info(matchId)
    .then((info) => {
      if (destroyed || !info) return;
      // Map-pool cover art goes into the shared cache, so the settings page can
      // draw the picker cards with it and survive a rotation of FACEIT's pool.
      if (info.mapPool.length > 0) void rememberMapArt(info.mapPool);
      const entries = Object.entries(info.nicknames);
      if (entries.length === 0) return;
      displayNames = new Map(entries);
      if (players.length > 0) {
        players = withDisplayNames(players);
        config.onPlayers?.(players);
        schedule();
      }
    })
    .catch(() => {
      /* no match/v2: fall back to the nicknames from the backend API */
    });

  // Phase 1: fast roster → buttons appear as soon as the lobby renders.
  void sendMessage<FaceitMatchInfo | null>({ kind: "get_match", match_id: matchId })
    .then((res) => {
      if (destroyed) return;
      if (res.ok && res.data) {
        // Deliver the match info even when phase 2 already enriched the
        // strips: the replay panel's map gate depends on it, and phase 2
        // carries no map data.
        config.onMatch?.(res.data);
        if (enriched) return;
        const roster = rosterFromMatch(res.data);
        if (roster.length > 0) {
          players = withDisplayNames(roster);
          config.onPlayers?.(players);
          apply();
          startStatsEnrichment();
          startCountries(players);
        }
      }
    })
    .catch(() => {
      /* match call failed, phase 2 may still populate the strips */
    });

  // Phase 2: full stats and scout data. Re-injected so the real numbers replace
  // the placeholders (strips are idempotent, so they are cleared first). A scout
  // fetch that failed inside the service worker arrives as a scout entry with no
  // status; such a batch, and a full phase failure, is retried on the
  // SCOUT_RETRY_DELAYS_MS schedule.
  let scoutAttempt = 0;
  const scheduleScoutRetry = (): void => {
    const delay = SCOUT_RETRY_DELAYS_MS[scoutAttempt++];
    if (delay === undefined) return;
    window.setTimeout(() => {
      if (!destroyed) runScoutPhase();
    }, delay);
  };
  const runScoutPhase = (): void => {
    void sendMessage<InlinePlayer[]>({ kind: "get_inline_players", match_id: matchId })
      .then((res) => {
        if (destroyed) return;
        const list =
          res.ok && Array.isArray(res.data) && res.data.length > 0 ? res.data : null;
        if (!list) {
          console.info(
            `${LOG} scout batch unavailable` +
              (res.ok ? " (empty)" : `: ${(res as { error?: string }).error ?? "error"}`),
          );
          scheduleScoutRetry();
          return;
        }
        players = withDisplayNames(list);
        enriched = true;
        config.onPlayers?.(players);
        clearRoomInline();
        apply();
        startStatsEnrichment();
        startCountries(players);
        const failed = list.filter((p) => p.scout && !p.scout.hasData && !p.scout.status);
        console.info(
          `${LOG} scout batch: ${list.length - failed.length}/${list.length} profiles ok` +
            (failed.length > 0
              ? `, failed: ${failed.map((p) => p.nickname).join(", ")}`
              : ""),
        );
        if (failed.length > 0) scheduleScoutRetry();
      })
      .catch(() => {
        // Background unavailable: the phase-1 buttons remain and the panel works.
        scheduleScoutRetry();
      });
  };
  runScoutPhase();

  return {
    refresh: schedule,
    destroy(): void {
      destroyed = true;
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
      clearHwmUi();
      clearNickBadges();
    },
  };
}
