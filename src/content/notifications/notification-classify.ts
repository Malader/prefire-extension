import type { ActivityItem } from "../room/faceit-internal-api";

export type NotifKind = "ban-report" | "elo-reverted";

export interface RowFacts {
  hrefNickname: string;
  text: string;
  timeLabel: string;
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ").trim();
}

function hasAny(text: string, tokens: readonly string[]): boolean {
  return tokens.some((t) => text.includes(t));
}

const SELF_SUBJECT = [
  "мы обнаружили за вами",
  "за вами нарушени",
  "вы были забанен",
  "ваш аккаунт забанен",
  "ваш аккаунт был забанен",
  "вам выдан",
  "восстановление elo",
  "восстановления elo",
  "разблокировк",
  "we have detected",
  "you have been given a cooldown",
  "you have been banned",
  "your account has been banned",
  "restoration of elo",
  "unbanning of your account",
] as const;

const BAN_TOKENS = ["забанен", "заблокирован", "banned"] as const;
const REPORT_TOKENS = ["репорт", "жалоб", "report"] as const;
const SKILL_RATING_TOKENS = ["рейтинг мастерства", "skill rating"] as const;
const ACTION_TAKEN_TOKENS = [
  "против игрока",
  "предприняты действия",
  "участвовали в одном или нескольких матчах",
  "readjusted",
  "action taken",
  "one or more matches",
] as const;

export function classifyByText(text: string): NotifKind | null {
  const message = normalize(text);
  if (!message || hasAny(message, SELF_SUBJECT)) return null;
  if (hasAny(message, BAN_TOKENS) && hasAny(message, REPORT_TOKENS)) return "ban-report";
  if (hasAny(message, SKILL_RATING_TOKENS) && hasAny(message, ACTION_TAKEN_TOKENS))
    return "elo-reverted";
  return null;
}

const KIND_BY_TYPE = new Map<string, NotifKind>([
  ["user_ban_notify", "ban-report"],
  ["user_elo_reverted", "elo-reverted"],
]);

export function kindOfActivityType(type: string): NotifKind | null {
  return KIND_BY_TYPE.get(type) ?? null;
}

export interface ResolvedNotification {
  kind: NotifKind;
  playerId: string;
  playerName: string;
  at: number;
  reason: string;
  ratingDelta: number | null;
  matchesPlayed: number | null;
}
const HHMM_RE = /(\d{1,2}):(\d{2})/;
const GMT_OFFSET_RE = /GMT([+-]\d{1,2})/i;

function sameWallClock(row: RowFacts, item: ActivityItem): boolean {
  const hhmm = HHMM_RE.exec(row.timeLabel);
  if (!hhmm) return true;
  const offset = GMT_OFFSET_RE.exec(row.timeLabel);
  const createdAt = new Date(item.createdAt);
  if (Number.isNaN(createdAt.getTime())) return true;
  // A clock label with a different UTC offset cannot be compared to local time directly.
  if (offset && Number(offset[1]) !== -createdAt.getTimezoneOffset() / 60) return true;
  return createdAt.getHours() === Number(hhmm[1]) && createdAt.getMinutes() === Number(hhmm[2]);
}

function canServe(kind: NotifKind, row: RowFacts, item: ActivityItem): boolean {
  if (kindOfActivityType(item.type) !== kind) return false;
  if (kind !== "ban-report") return sameWallClock(row, item);
  const nick = row.hrefNickname.trim().toLowerCase();
  return nick !== "" && nick === (item.reference?.name ?? "").trim().toLowerCase();
}

export function resolveRows(rows: RowFacts[], feed: ActivityItem[]): Array<ResolvedNotification | null> {
  const resolved: Array<ResolvedNotification | null> = [];
  // Both lists run newest first. Each feed item can account for at most one visible row.
  let cursor = 0;
  for (const row of rows) {
    const kind = classifyByText(row.text);
    if (!kind) {
      resolved.push(null);
      continue;
    }
    const hrefName = kind === "ban-report" ? row.hrefNickname : "";
    let matchedIndex = -1;
    for (let i = cursor; i < feed.length; i++) {
      if (canServe(kind, row, feed[i])) {
        matchedIndex = i;
        break;
      }
    }
    if (matchedIndex === -1) {
      resolved.push({
        kind,
        playerId: "",
        playerName: hrefName,
        at: 0,
        reason: "",
        ratingDelta: null,
        matchesPlayed: null,
      });
      continue;
    }
    cursor = matchedIndex + 1;

    const item = feed[matchedIndex];
    resolved.push({
      kind,
      playerId: item.reference?.id ?? "",
      playerName: item.reference?.name || hrefName,
      at: item.createdAt,
      reason: item.reason,
      ratingDelta: item.ratingDelta,
      matchesPlayed: item.matchesPlayed,
    });
  }
  return resolved;
}
