/**
 * Small badges on the nickname line of a player's card:
 *
 *   - REGION FLAG before the nickname: an <img> from FACEIT's own frontend CDN,
 *     the same PNGs the site itself uses, 10px tall with a 2px radius. The
 *     country comes from the users endpoint, since the match roster does not
 *     carry it, and is loaded by the layer.
 *   - WIN/LOSS STREAK BADGE after the nickname: an SVG square with an up or
 *     down triangle, green or red, plus a counter. It shows from a streak of
 *     two, and reads "N+" when the whole sample is one unbroken run (see
 *     computeStreak in recent-stats.ts).
 *
 * Both mount idempotently against their data markers and survive re-renders
 * through the layer's apply cycle, like every other injected node. The nickname
 * is located with the same case-insensitive leaf finder the "have we met" badge
 * uses.
 */

import { t } from "../../shared/i18n";
import { REGION_FLAG_ATTR, STREAK_ATTR } from "../shared/injected-attrs";
import { nickLeaf } from "./have-we-met-ui";
import type { Streak } from "./recent-stats";

export { REGION_FLAG_ATTR, STREAK_ATTR };

/** FACEIT's own CDN: the same flag PNGs the site renders. */
const FLAG_CDN =
  "https://cdn-frontend.faceit.com/web/112-1536332382/src/app/assets/images-compress/flags";

// The image is hidden until it has loaded. Without that the nickname shifted
// twice, first by the margin and then by the width of the decoded PNG.
const FLAG_CSS = `
:host { all: initial; }
.flag {
  border-radius:2px; width:auto; height:10px; margin-right:2px;
  display:none; -webkit-user-drag:none;
  /* A thin light inset outline: flags with a light edge, such as Japan or
   * Poland, otherwise dissolve into FACEIT's dark card. */
  outline:1px solid rgba(255,255,255,.1); outline-offset:-1px;
}
.flag.loaded { display:block; }
`;

/**
 * The region flag BEFORE the nickname. `country` is a lowercase ISO code; an
 * empty code, or a missing nickname leaf, renders nothing at all rather than a
 * placeholder.
 *
 * The host is NOT removed when the image fails to load, only hidden. The host
 * is the sole idempotency marker, and removing it would spin the layer's apply
 * loop forever (remove → mutation → apply → fresh mount → same broken URL →
 * remove...) with network spam for the whole life of the room, which is exactly
 * what an ad blocker on that CDN would trigger.
 */
export function mountRegionFlag(
  card: HTMLElement,
  nickname: string,
  country: string,
): void {
  if (!country) return;
  if (card.querySelector(`[${REGION_FLAG_ATTR}]`)) return;
  const anchor = nickLeaf(card, nickname);
  if (!anchor?.parentElement) return;

  const host = document.createElement("span");
  host.setAttribute(REGION_FLAG_ATTR, country);
  host.style.display = "inline-flex";
  host.style.alignItems = "center";
  host.style.verticalAlign = "middle";
  // Purely decorative: it must not intercept clicks or selection on the card.
  host.style.pointerEvents = "none";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = FLAG_CSS;
  const img = document.createElement("img");
  img.className = "flag";
  img.draggable = false;
  img.src = `${FLAG_CDN}/${country.toUpperCase()}.png`;
  img.alt = country;
  img.addEventListener("load", () => img.classList.add("loaded"));
  img.addEventListener("error", () => {
    host.style.display = "none";
  });
  shadow.append(style, img);
  anchor.insertAdjacentElement("beforebegin", host);
}

// Badge CSS. The font is Play, as used by FACEIT itself.
const STREAK_CSS = `
:host { all: initial; }
.streak {
  white-space:nowrap; -webkit-user-select:none; user-select:none;
  border:1px solid; border-radius:4px; align-items:center; gap:5px;
  height:19px; padding:2px 8px 2px 3px; box-sizing:border-box;
  font-size:11px; font-weight:700; line-height:1; display:inline-flex;
  font-family:'Play',system-ui,sans-serif;
  font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
}
.streak svg { flex:none; display:block; }
.streak.win { color:#6fbf73; background:#273027; border-color:#6fbf7359; }
.streak.win svg { color:#2f9e44; }
.streak.loss { color:#d9534f; background:#342423; border-color:#d9534f59; }
.streak.loss svg { color:#d9534f; }
`;

/** A streak of a single match is not a streak. */
const STREAK_MIN = 2;

// Streak icons: a flame for wins (lucide `flame`) and a downward trend for
// losses (lucide `trending-down`), which echoes the form sparkline FACEIT shows
// next to ELO on its own cards.
const FLAME_PATHS =
  '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>';
const TREND_DOWN_PATHS =
  '<polyline points="22 17 13.5 8.5 8.5 13.5 2 7"/>' +
  '<polyline points="16 17 22 17 22 11"/>';

function streakIconHtml(type: Streak["type"]): string {
  // 13px matches the badge's content box exactly (19px minus borders and
  // padding). A 12px glyph in a 13px box produced a half-pixel offset and
  // looked blurry at non-integer display scaling.
  return (
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none"' +
    ' stroke="currentColor" stroke-width="2.2" stroke-linecap="round"' +
    ` stroke-linejoin="round" aria-hidden="true">${
      type === "win" ? FLAME_PATHS : TREND_DOWN_PATHS
    }</svg>`
  );
}

/**
 * The streak badge, directly AFTER the nickname: a compact icon plus a number.
 * Not mounted for streaks shorter than STREAK_MIN.
 */
export function mountStreakBadge(
  card: HTMLElement,
  nickname: string,
  streak: Streak,
): void {
  if (streak.count < STREAK_MIN) return;
  if (card.querySelector(`[${STREAK_ATTR}]`)) return;
  const anchor = nickLeaf(card, nickname);
  if (!anchor?.parentElement) return;

  const host = document.createElement("span");
  host.setAttribute(STREAK_ATTR, streak.type);
  host.style.display = "inline-flex";
  host.style.verticalAlign = "middle";
  host.style.marginLeft = "6px";
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = STREAK_CSS;
  const badge = document.createElement("span");
  badge.className = `streak ${streak.type}`;
  const label = streak.capped ? `${streak.count}+` : `${streak.count}`;
  badge.setAttribute(
    "title",
    t(streak.type === "win" ? "streak.winTitle" : "streak.lossTitle", {
      n: label,
    }),
  );
  badge.innerHTML = `${streakIconHtml(streak.type)}<span class="n">${label}</span>`;
  shadow.append(style, badge);
  // Directly after the nickname; the "have we met" badge moves itself past the
  // streak (see have-we-met-ui).
  anchor.insertAdjacentElement("afterend", host);
}

/** Room teardown: remove every flag and streak badge. */
export function clearNickBadges(): void {
  document
    .querySelectorAll(`[${REGION_FLAG_ATTR}], [${STREAK_ATTR}]`)
    .forEach((e) => e.remove());
}
