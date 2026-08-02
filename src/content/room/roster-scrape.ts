// Reuse the data FACEIT has already rendered in the match room: each player's
// avatar, ELO and level are read straight from their roster row, the same row
// that is located for the inline strip anyway. This saves the panel a set of
// API requests and always shows current values.
//
// The scrape is best-effort: FACEIT's markup can change, so every piece of data
// is optional and the caller keeps an API fallback.

import { rosterCellForPlayer } from "./room-inline-layer";
import { INLINE_ATTR } from "../shared/injected-attrs";

export interface DomRosterEntry {
  avatar?: string;
  elo?: number;
  level?: number;
}

export type RosterScraper = (nicknames: string[]) => Map<string, DomRosterEntry>;

/** Decorative frames and borders around an avatar, which are NOT the avatar. */
const FRAME_LIKE = /frame|border|decor|cosmetic|ring|halo/i;
/** Other functional images: flags, level icons, logos and badges. */
const NON_AVATAR_SRC = /flags?[/_-]|skill|level|logo|badge|icon|banner|background/i;
const LEVEL_FROM_TEXT = /(?:skill[\s_-]*)?level[\s_-]*(\d{1,2})/i;
const LEVEL_FROM_SRC = /(?:skill|lvl|level)[\s_-]*(?:level[\s_-]*)?(\d{1,2})/i;

function attr(el: Element, name: string): string {
  return el.getAttribute(name) ?? "";
}

/** The element's own class plus those of two ancestors: FACEIT's meaningful
 *  prefixes (Avatar__, AvatarFrame__ and so on) sit on the wrappers. */
function classContext(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  for (let i = 0; i < 3 && cur; i++) {
    parts.push(typeof cur.className === "string" ? cur.className : "");
    cur = cur.parentElement;
  }
  return parts.join(" ");
}

function isFrameLike(el: Element, src: string): boolean {
  if (FRAME_LIKE.test(src)) return true;
  const ownClass = typeof el.className === "string" ? el.className : "";
  if (FRAME_LIKE.test(ownClass)) return true;
  // The wrapper around an avatar carries the frame marker, but the REAL avatar
  // is inside that same wrapper, so by ancestor classes an element counts as a
  // frame only when it is not itself marked as an avatar.
  if (/avatar/i.test(ownClass)) return false;
  return FRAME_LIKE.test(classContext(el));
}

/** Extract the url from an inline background-image. */
function bgUrl(el: Element): string | null {
  const style = attr(el, "style");
  const m = /background(?:-image)?\s*:[^;]*url\(\s*['"]?([^'")]+)/i.exec(style);
  return m ? m[1] : null;
}

function pickAvatar(row: HTMLElement, nick: string): string | undefined {
  const imgs = Array.from(row.querySelectorAll<HTMLImageElement>("img[src]"));
  const score = (img: HTMLImageElement): number => {
    const src = attr(img, "src");
    if (!src || isFrameLike(img, src)) return -1;
    const alt = attr(img, "alt").trim().toLowerCase();
    const cls = classContext(img);
    // The higher the score, the more certain this is the avatar itself rather
    // than a functional image.
    if (alt === nick) return 4;
    if (/avatar/i.test(cls) && !NON_AVATAR_SRC.test(src)) return 3;
    if (/\/avatars?\//i.test(src)) return 2;
    if (/avatar/i.test(src)) return 1;
    // FACEIT serves player avatars from its CDN under an images path with no
    // "avatar" token in the URL, but they are the player's photo. Accept them
    // when they are neither a flag, level icon or badge (NON_AVATAR_SRC) nor a
    // frame.
    if (/faceit-cdn\.net\/images\//i.test(src) && !NON_AVATAR_SRC.test(src)) return 2;
    return -1; // never take just any image; the API fallback is better
  };
  let best: { src: string; s: number } | null = null;
  for (const img of imgs) {
    const s = score(img);
    if (s > (best?.s ?? 0)) best = { src: attr(img, "src"), s };
  }
  if (best) return best.src;

  // Avatars set through background-image, as some FACEIT builds do. All
  // elements with a style attribute are queried and filtered through bgUrl: the
  // substring selector '[style*="url("]' is valid in Chrome, but the unbalanced
  // parenthesis breaks the parser in some engines (happy-dom in the tests),
  // while the result here is identical.
  for (const el of Array.from(row.querySelectorAll<HTMLElement>("[style]"))) {
    const url = bgUrl(el);
    if (!url || isFrameLike(el, url)) continue;
    if (/avatar/i.test(classContext(el)) || /\/avatars?\//i.test(url)) return url;
  }
  return undefined;
}

function pickLevel(row: HTMLElement): number | undefined {
  // 1) Explicit attributes: an aria-label or alt of "skill level 10", or a src
  //    containing skill_level_10.
  for (const el of Array.from(
    row.querySelectorAll<HTMLElement>("[aria-label], img[alt], img[src], [title]"),
  )) {
    const m =
      LEVEL_FROM_TEXT.exec(attr(el, "aria-label")) ??
      LEVEL_FROM_TEXT.exec(attr(el, "alt")) ??
      LEVEL_FROM_TEXT.exec(attr(el, "title")) ??
      LEVEL_FROM_SRC.exec(attr(el, "src"));
    if (m) {
      const lvl = Number(m[1]);
      if (lvl >= 1 && lvl <= 10) return lvl;
    }
  }
  // 2) An icon component with "skill" in its class.
  for (const el of Array.from(row.querySelectorAll<HTMLElement>('[class*="skill" i]'))) {
    // 2a) The SVG icon carries its label in a child <title> ("Skill level 10"),
    //     while the number itself is duplicated across a dozen decoy <text>
    //     nodes, so the level is read from the title rather than the icon's
    //     textContent.
    const title = el.querySelector("title");
    const mt = title ? LEVEL_FROM_TEXT.exec(title.textContent ?? "") : null;
    if (mt) {
      const lvl = Number(mt[1]);
      if (lvl >= 1 && lvl <= 10) return lvl;
    }
    // 2b) Older markup: the number sits as plain text inside the icon.
    const t = (el.textContent ?? "").trim();
    if (/^(10|[1-9])$/.test(t)) return Number(t);
  }
  return undefined;
}

function pickElo(row: HTMLElement): number | undefined {
  // ELO is a "clean" three or four digit number. Whole LEAF elements are
  // checked: React splits numbers across several text nodes separated by
  // comments (<span>1<!-- -->752</span>), so individual nodes cannot be matched.
  // FACEIT writes match counters with a thousands separator, so those are
  // filtered out.
  const leaves = Array.from(row.querySelectorAll<HTMLElement>("*")).filter(
    (el) => el.childElementCount === 0 && !el.closest(`[${INLINE_ATTR}]`),
  );
  for (const el of leaves) {
    const t = (el.textContent ?? "").trim();
    if (!/^\d{3,4}$/.test(t)) continue;
    const v = Number(t);
    if (v >= 100 && v <= 9999) return v;
  }
  return undefined;
}

/** Read one player's data from their roster row. A pure function, tested
 *  against a fixture. */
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

/**
 * Build a map of lowercase nickname → data for every player whose row is
 * currently in the room's DOM. Players who are not present simply do not appear
 * in the map.
 */
export function scrapeRoomRoster(nicknames: string[]): Map<string, DomRosterEntry> {
  const map = new Map<string, DomRosterEntry>();
  for (const nickname of nicknames) {
    const row = rosterCellForPlayer({ nickname });
    if (!row) {
      console.debug("[prefire] dom roster: row not found for", nickname);
      continue;
    }
    const entry = scrapeRosterEntry(row, nickname);
    console.debug("[prefire] dom roster:", nickname, entry);
    if (entry.avatar || entry.elo != null || entry.level != null) {
      map.set(nickname.trim().toLowerCase(), entry);
    }
  }
  return map;
}
