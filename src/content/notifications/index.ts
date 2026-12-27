import { setNotifDataState, startNotifWatcher, type NotifWatcher } from "./notification-detector";
import { notifRowNickname, notifRowText, notifRowTimeLabel } from "./notification-selectors";
import {
  classifyByText,
  kindOfActivityType,
  resolveRows,
  type ResolvedNotification,
  type RowFacts,
} from "./notification-classify";
import { attributeMatches, type NotifAttribution } from "./notification-attribution";
import {
  clearNotifUi,
  closeNotifPopover,
  updateNotifButton,
  type NotifCardData,
  type NotifStrings,
} from "./notification-ui";
import { buildHwmHistogram, parseEndTime, type HwmHistogramEntry } from "../room/have-we-met-data";
import {
  fetchActivityFeed,
  fetchMatchV2Info,
  fetchSelfMatchHistory,
  fetchSelfMatchMaps,
  fetchSelfPlayerId,
  fetchSharedMatches,
  type ActivityItem,
  type HistoryMatch,
} from "../room/faceit-internal-api";
import { gateContentScript, type EnabledGate, type EnabledGateHooks } from "../shared/enabled-gate";
import { NOTIF_ATTR } from "../shared/injected-attrs";
import { gateLanguage } from "../shared/language-gate";
import { t, type MessageKey } from "../../shared/i18n";

const FEED_PAGE_LIMIT = 30;
const FEED_MAX_PAGES = 5;
const FEED_RETRY_MS = 60_000;
const SHARED_LOOKUP_MAX = 6;
const SHARED_MAP_LOOKUP_MAX = 3;
let watcher: NotifWatcher | null = null;
let gate: EnabledGate | null = null;

type Phase = "idle" | "loading" | "ready" | "failed" | "anon";
let phase: Phase = "idle";
// Ignore responses from a previous language or a disabled notification view.
let dataToken = 0;
let failedAt = 0;

interface LoadedData {
  selfId: string;
  feed: ActivityItem[];
  histogram: Map<string, HwmHistogramEntry>;
  maps: Map<string, string> | null;
}

let loaded: LoadedData | null = null;
let sharedLookups = new Map<string, "pending" | HistoryMatch[]>();
let sharedMaps = new Map<string, string>();
let feedServiceable = 0;
let feedExhausted = false;
let feedCapped = false;
let lastRows: HTMLElement[] = [];
let lastFacts: RowFacts[] = [];
let rendered = new WeakMap<HTMLElement, string>();
const REASON_KEYS = new Map<string, MessageKey>([
  ["smurfing", "notif.reason.smurfing"],
  ["multipleaccounts", "notif.reason.multipleAccounts"],
  ["unsportsmanlikeconduct", "notif.reason.unsportsmanlikeConduct"],
  ["cheating", "notif.reason.cheating"],
  ["verbalabuse", "notif.reason.verbalAbuse"],
  ["griefing", "notif.reason.griefing"],
]);

function reasonText(raw: string): string {
  const key = REASON_KEYS.get(raw.toLowerCase().replace(/[^a-z]/g, ""));
  return key ? t(key) : raw;
}

function notifStrings(matchCount: number, dataFailed: boolean, unpaired: boolean): NotifStrings {
  return {
    btn: t("notif.btn"),
    ariaFor: t("notif.btnAriaFor"),
    ariaNoName: t("notif.btnAria"),
    titleBan: t("notif.titleBan"),
    titleElo: t("notif.titleElo"),
    reasonLabel: t("notif.reasonLabel"),
    matchHeading: t("notif.matchHeading"),
    matchesHeading: t("notif.matchesHeading"),
    withLabel: t("notif.with"),
    againstLabel: t("notif.against"),
    win: t("notif.win"),
    loss: t("notif.loss"),
    exact: matchCount === 1 ? t("notif.exactOne") : t("notif.exact", { n: matchCount }),
    uncertain: matchCount === 1 ? t("notif.uncertainOne") : t("notif.uncertain", { n: matchCount }),
    notFound: dataFailed ? t("notif.error") : unpaired ? t("notif.unpaired") : t("notif.outOfWindow"),
    loading: t("notif.loading"),
    now: t("notif.now"),
    agoMin: t("notif.agoMin"),
    agoHour: t("notif.agoHour"),
    agoDay: t("notif.agoDay"),
    agoWeek: t("notif.agoWeek"),
    agoMonth: t("notif.agoMonth"),
  };
}

function pageLocale(): string {
  const locale = window.location.pathname.split("/")[1] ?? "";
  return /^[a-z]{2}$/i.test(locale) ? locale.toLowerCase() : "en";
}

function readRowFacts(row: HTMLElement): RowFacts {
  return {
    hrefNickname: notifRowNickname(row),
    text: notifRowText(row),
    timeLabel: notifRowTimeLabel(row),
  };
}

async function loadFeed(
  selfId: string,
  requiredRows: number,
): Promise<{
  items: ActivityItem[];
  exhausted: boolean;
  capped: boolean;
  partial: boolean;
} | null> {
  const items: ActivityItem[] = [];
  let before: number | undefined;
  let exhausted = false;
  let capped = true;
  let partial = false;
  for (let page = 1; page <= FEED_MAX_PAGES; page++) {
    const chunk = await fetchActivityFeed(selfId, {
      limit: FEED_PAGE_LIMIT,
      beforeMs: before,
    });
    if (!chunk) {
      if (items.length === 0) return null;
      capped = false;
      partial = true;
      break;
    }
    items.push(...chunk);
    if (chunk.length < FEED_PAGE_LIMIT) {
      exhausted = true;
      capped = false;
      break;
    }
    if (serviceableCount(items) >= requiredRows) {
      capped = false;
      break;
    }
    // A repeated page cannot move the cursor further back in time.
    const oldest = Math.min(...chunk.map((item) => item.createdAt));
    if (!Number.isFinite(oldest) || oldest <= 0 || (before !== undefined && oldest >= before)) {
      exhausted = true;
      capped = false;
      break;
    }
    before = oldest;
  }
  return { items, exhausted, capped, partial };
}

function serviceableCount(items: ActivityItem[]): number {
  return items.reduce((n, a) => n + (kindOfActivityType(a.type) === null ? 0 : 1), 0);
}

function ensureData(requiredRows: number): void {
  if (phase === "loading") return;
  if ((phase === "anon" || phase === "failed") && Date.now() - failedAt < FEED_RETRY_MS) return;
  if (phase === "ready" && (feedExhausted || feedCapped || feedServiceable >= requiredRows)) return;
  void loadData(requiredRows);
}

async function loadData(requiredRows: number): Promise<void> {
  const token = ++dataToken;
  phase = "loading";
  setNotifDataState("loading");
  try {
    await runDataLoad(token, requiredRows);
  } catch {
    if (token !== dataToken) return;
    phase = "failed";
    failedAt = Date.now();
    setNotifDataState("feed-error");
  }
}

async function runDataLoad(token: number, requiredRows: number): Promise<void> {
  const selfId = await fetchSelfPlayerId();
  if (token !== dataToken) return;
  if (!selfId) {
    phase = "anon";
    failedAt = Date.now();
    setNotifDataState("anon");
    clearNotifUi();
    rendered = new WeakMap();
    return;
  }
  const [feed, history, maps] = await Promise.all([
    loadFeed(selfId, requiredRows),
    fetchSelfMatchHistory(selfId),
    fetchSelfMatchMaps(selfId),
  ]);
  if (token !== dataToken) return;
  const complete = feed !== null && !feed.partial && history !== null;
  loaded = {
    selfId,
    feed: feed?.items ?? [],
    histogram: history ? buildHwmHistogram(selfId, history, maps) : new Map(),
    maps,
  };
  sharedLookups = new Map();
  sharedMaps = new Map();
  feedServiceable = serviceableCount(loaded.feed);
  feedExhausted = feed?.exhausted ?? false;
  feedCapped = feed?.capped ?? false;
  phase = complete ? "ready" : "failed";
  if (!complete) failedAt = Date.now();
  setNotifDataState(complete ? "ready" : "feed-error");
  render();
}

function requestSharedMatches(playerId: string): void {
  if (!loaded || sharedLookups.has(playerId)) return;
  if (sharedLookups.size >= SHARED_LOOKUP_MAX) {
    return;
  }
  sharedLookups.set(playerId, "pending");

  const token = dataToken;
  const selfId = loaded.selfId;
  void (async () => {
    let matches: HistoryMatch[] | null = null;
    try {
      matches = await fetchSharedMatches(selfId, playerId);
    } catch {
      // The initial history can still supply candidate matches.
    }
    if (token !== dataToken) return;
    sharedLookups.set(playerId, matches ?? []);
    render();
    if (matches && matches.length > 0) {
      await fillSharedMaps(matches, token);
      if (token !== dataToken) return;
      render();
    }
  })();
}

function knownMap(matchId: string): boolean {
  const base = loaded?.maps;
  return Boolean((base instanceof Map && base.get(matchId)) || sharedMaps.get(matchId));
}

async function fillSharedMaps(matches: HistoryMatch[], token: number): Promise<void> {
  const wanted = [...matches]
    .sort((a, b) => matchEndMs(b) - matchEndMs(a))
    .slice(0, SHARED_MAP_LOOKUP_MAX)
    .filter((m) => !knownMap(m.matchId));
  if (wanted.length === 0) return;
  const found = await Promise.all(
    wanted.map(async (m): Promise<string> => {
      try {
        return (await fetchMatchV2Info(m.matchId))?.pickedMap ?? "";
      } catch {
        return "";
      }
    }),
  );
  if (token !== dataToken) return;
  for (let i = 0; i < wanted.length; i++) {
    if (found[i]) sharedMaps.set(wanted[i].matchId, found[i]);
  }
}

function matchEndMs(m: HistoryMatch): number {
  return parseEndTime(m.finishedAt || m.startedAt || "");
}

function mapsWithShared(base: Map<string, string> | null): Map<string, string> | null {
  if (sharedMaps.size === 0) return base;
  const merged = new Map(base instanceof Map ? base : []);
  for (const [matchId, map] of sharedMaps) merged.set(matchId, map);
  return merged;
}

function cardData(notification: ResolvedNotification, locale: string): NotifCardData {
  let attribution: NotifAttribution =
    loaded && notification.playerId
      ? attributeMatches(
          loaded.selfId,
          loaded.histogram,
          notification.playerId,
          notification.at,
          notification.matchesPlayed,
        )
      : { matches: [], exact: false };

  const reportedCountMatches =
    notification.matchesPlayed !== null && attribution.matches.length === notification.matchesPlayed;
  let awaitingSharedHistory = false;
  if (loaded && notification.playerId && !reportedCountMatches && phase === "ready") {
    if (!sharedLookups.has(notification.playerId)) requestSharedMatches(notification.playerId);
    const lookup = sharedLookups.get(notification.playerId);
    if (lookup === "pending") {
      awaitingSharedHistory = true;
    } else if (lookup !== undefined) {
      const sharedHistory = attributeMatches(
        loaded.selfId,
        buildHwmHistogram(loaded.selfId, lookup, mapsWithShared(loaded.maps)),
        notification.playerId,
        notification.at,
        notification.matchesPlayed,
      );
      if (sharedHistory.matches.length > 0 || attribution.matches.length === 0) {
        attribution = sharedHistory;
      }
    }
  }
  const pending = phase === "idle" || phase === "loading" || awaitingSharedHistory;
  return {
    kind: notification.kind,
    playerName: notification.playerName,
    reason: notification.reason ? reasonText(notification.reason) : "",
    matches: attribution.matches,
    exact: attribution.exact,
    state: pending ? "loading" : attribution.matches.length > 0 ? "ready" : "not-found",
    locale,
  };
}

function cardSignature(data: NotifCardData, dataFailed: boolean, unpaired: boolean): string {
  return [
    data.kind,
    data.state,
    data.playerName,
    data.reason,
    data.exact,
    data.locale,
    dataFailed,
    unpaired,
    data.matches.map((m) => `${m.matchId}:${m.map}`).join(","),
  ].join("|");
}

function render(): void {
  if (phase === "anon") return;
  if (lastRows.length === 0) return;
  const resolved = resolveRows(lastFacts, loaded?.feed ?? []);
  const locale = pageLocale();
  const dataFailed = phase === "failed";
  for (const [index, row] of lastRows.entries()) {
    const notification = resolved[index];
    if (!notification || !row.isConnected) continue;
    const rowUnpaired = !notification.playerId;
    const data = cardData(notification, locale);
    const signature = cardSignature(data, dataFailed, rowUnpaired);
    // The tray can replace a row's contents while keeping the row itself.
    if (rendered.get(row) === signature && row.querySelector(`[${NOTIF_ATTR}]`)) continue;
    rendered.set(row, signature);
    updateNotifButton(row, data, notifStrings(data.matches.length, dataFailed, rowUnpaired));
  }
}

function onScan(rows: HTMLElement[]): void {
  const facts = rows.map(readRowFacts);
  const relevantRows = facts.reduce(
    (count, row) => (classifyByText(row.text) === null ? count : count + 1),
    0,
  );
  if (relevantRows === 0) return;
  lastRows = rows;
  lastFacts = facts;
  ensureData(relevantRows);
  render();
}

const hooks: EnabledGateHooks = {
  start(): void {
    watcher = startNotifWatcher(onScan);
  },
  stop(): void {
    watcher?.destroy();
    watcher = null;
    closeNotifPopover();
    clearNotifUi();
    dataToken++;
    loaded = null;
    sharedLookups = new Map();
    sharedMaps = new Map();
    phase = "idle";
    failedAt = 0;
    feedServiceable = 0;
    feedExhausted = false;
    feedCapped = false;
    lastRows = [];
    lastFacts = [];
    rendered = new WeakMap();
  },
};
gateLanguage(() => {
  if (gate?.isRunning()) {
    hooks.stop();
    hooks.start();
  }
});
gate = gateContentScript(hooks, { featureKey: "notificationMatchLinkEnabled" });
