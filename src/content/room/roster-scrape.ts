import { rosterCellForPlayer } from "./room-inline-layer";
import { roomRoot } from "./faceit-selectors";
import { INLINE_ATTR } from "../shared/injected-attrs";

export interface DomRosterEntry {
  avatar?: string;
  elo?: number;
  level?: number;
}
const FRAME_LIKE = /frame|border|decor|cosmetic|ring|halo/i;
const NON_AVATAR_SRC = /flags?[/_-]|skill|level|logo|badge|icon|banner|background/i;
const LEVEL_FROM_TEXT = /(?:skill[\s_-]*)?level[\s_-]*(\d{1,2})/i;
const LEVEL_FROM_SRC = /(?:skill|lvl|level)[\s_-]*(?:level[\s_-]*)?(\d{1,2})/i;

function attr(el: Element, name: string): string {
  return el.getAttribute(name) ?? "";
}

function classContext(el: Element): string {
  const parts: string[] = [];
  let ancestor: Element | null = el;
  for (let i = 0; i < 3 && ancestor; i++) {
    parts.push(typeof ancestor.className === "string" ? ancestor.className : "");
    ancestor = ancestor.parentElement;
  }
  return parts.join(" ");
}

function isFrameLike(el: Element, src: string): boolean {
  if (FRAME_LIKE.test(src)) return true;
  const ownClass = typeof el.className === "string" ? el.className : "";
  if (FRAME_LIKE.test(ownClass)) return true;
  if (/avatar/i.test(ownClass)) return false;
  return FRAME_LIKE.test(classContext(el));
}

function backgroundUrl(el: Element): string | null {
  const style = attr(el, "style");
  const match = /background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)/i.exec(style);
  return match ? match[1] : null;
}

function pickAvatar(row: HTMLElement, nick: string): string | undefined {
  const images = Array.from(row.querySelectorAll<HTMLImageElement>("img[src]"));
  const scoreImage = (img: HTMLImageElement): number => {
    const src = attr(img, "src");
    // Decorative frames often share the avatar container and can be larger than the photo.
    if (!src || isFrameLike(img, src)) return -1;
    const alt = attr(img, "alt").trim().toLowerCase();
    const cls = classContext(img);
    if (alt === nick) return 4;
    if (/avatar/i.test(cls) && !NON_AVATAR_SRC.test(src)) return 3;
    if (/\/avatars?\//i.test(src)) return 2;
    if (/avatar/i.test(src)) return 1;
    if (/faceit-cdn\.net\/images\//i.test(src) && !NON_AVATAR_SRC.test(src)) return 2;
    return -1;
  };

  let bestSrc: string | undefined;
  let bestScore = 0;
  for (const image of images) {
    const score = scoreImage(image);
    if (score > bestScore) {
      bestScore = score;
      bestSrc = attr(image, "src");
    }
  }
  if (bestSrc) return bestSrc;

  for (const el of Array.from(row.querySelectorAll<HTMLElement>("[style]"))) {
    const url = backgroundUrl(el);
    if (!url || isFrameLike(el, url)) continue;
    if (/avatar/i.test(classContext(el)) || /\/avatars?\//i.test(url)) return url;
  }
  return undefined;
}

function pickLevel(row: HTMLElement): number | undefined {
  for (const el of Array.from(
    row.querySelectorAll<HTMLElement>("[aria-label], img[alt], img[src], [title]"),
  )) {
    const match =
      LEVEL_FROM_TEXT.exec(attr(el, "aria-label")) ??
      LEVEL_FROM_TEXT.exec(attr(el, "alt")) ??
      LEVEL_FROM_TEXT.exec(attr(el, "title")) ??
      LEVEL_FROM_SRC.exec(attr(el, "src"));
    if (match) {
      const level = Number(match[1]);
      if (level >= 1 && level <= 10) return level;
    }
  }
  for (const el of Array.from(row.querySelectorAll<HTMLElement>('[class*="skill" i]'))) {
    const title = el.querySelector("title");
    const titleMatch = title ? LEVEL_FROM_TEXT.exec(title.textContent ?? "") : null;
    if (titleMatch) {
      const level = Number(titleMatch[1]);
      if (level >= 1 && level <= 10) return level;
    }
    const text = (el.textContent ?? "").trim();
    if (/^(10|[1-9])$/.test(text)) return Number(text);
  }
  return undefined;
}

function pickElo(row: HTMLElement): number | undefined {
  // Exclude the injected strip so a rerender cannot read its own statistics as ELO.
  const leaves = Array.from(row.querySelectorAll<HTMLElement>("*")).filter(
    (el) => el.childElementCount === 0 && !el.closest(`[${INLINE_ATTR}]`),
  );
  for (const el of leaves) {
    const text = (el.textContent ?? "").trim();
    if (!/^\d{3,4}$/.test(text)) continue;
    const elo = Number(text);
    if (elo >= 100 && elo <= 9999) return elo;
  }
  return undefined;
}

export function scrapeRosterEntry(row: HTMLElement, nickname: string): DomRosterEntry {
  const out: DomRosterEntry = {};
  const nick = nickname.trim().toLowerCase();
  const avatar = pickAvatar(row, nick);
  if (avatar) out.avatar = avatar;
  const level = pickLevel(row);
  if (level != null) out.level = level;
  const elo = pickElo(row);
  if (elo != null) out.elo = elo;
  return out;
}

export function scrapeRoomRoster(nicknames: string[]): Map<string, DomRosterEntry> {
  const map = new Map<string, DomRosterEntry>();
  const root = roomRoot();
  for (const nickname of nicknames) {
    const row = rosterCellForPlayer({ nickname }, root);
    if (!row) continue;
    const entry = scrapeRosterEntry(row, nickname);
    if (entry.avatar || entry.elo != null || entry.level != null) {
      map.set(nickname.trim().toLowerCase(), entry);
    }
  }
  return map;
}
