import { t } from "../../shared/i18n";
import { REGION_FLAG_ATTR, STREAK_ATTR } from "../shared/injected-attrs";
import { nickLeaf } from "./have-we-met-ui";
import { FLAME_PATHS, TREND_DOWN_PATHS } from "../shared/lucide";
import type { Streak } from "./recent-stats";
import { FONT_SANS } from "../../shared/fonts";

export { REGION_FLAG_ATTR, STREAK_ATTR };
const FLAG_CDN =
  "https://cdn-frontend.faceit.com/web/112-1536332382/src/app/assets/images-compress/flags";
const FLAG_CSS = `
:host { all: initial; }
.flag {
  border-radius:2px; width:auto; height:10px; margin-right:2px;
  display:none; -webkit-user-drag:none;

  outline:1px solid rgba(255,255,255,.1); outline-offset:-1px;
}
.flag.loaded { display:block; }
`;

export function mountRegionFlag(card: HTMLElement, nickname: string, country: string): void {
  if (!country) return;
  if (card.querySelector(`[${REGION_FLAG_ATTR}]`)) return;
  const anchor = nickLeaf(card, nickname);
  if (!anchor?.parentElement) return;
  const host = document.createElement("span");
  host.setAttribute(REGION_FLAG_ATTR, country);
  host.hidden = true;
  host.style.display = "inline-flex";
  host.style.alignItems = "center";
  host.style.verticalAlign = "middle";
  host.style.pointerEvents = "none";

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = FLAG_CSS;

  const img = document.createElement("img");
  img.className = "flag";
  img.draggable = false;
  img.src = `${FLAG_CDN}/${country.toUpperCase()}.png`;
  img.alt = country;
  img.addEventListener("load", () => {
    img.classList.add("loaded");
    host.hidden = false;
  });
  img.addEventListener("error", () => {
    host.hidden = true;
    host.style.display = "none";
  });
  shadow.append(style, img);
  anchor.insertAdjacentElement("beforebegin", host);
}

const STREAK_CSS = `
:host { all: initial; }
.streak {
  white-space:nowrap; -webkit-user-select:none; user-select:none;
  border:1px solid; border-radius:4px; align-items:center; gap:5px;
  height:19px; padding:2px 8px 2px 3px; box-sizing:border-box;
  font-size:11px; font-weight:700; line-height:1; display:inline-flex;
  font-family:${FONT_SANS};
  font-variant-numeric:tabular-nums; -webkit-font-smoothing:antialiased;
}
.streak svg { flex:none; display:block; }
.streak.win { color:#6fbf73; background:#273027; border-color:#6fbf7359; }
.streak.win svg { color:#2f9e44; }
.streak.loss { color:#d9534f; background:#342423; border-color:#d9534f59; }
.streak.loss svg { color:#d9534f; }
`;

const STREAK_MIN = 2;

function streakIconHtml(type: Streak["type"]): string {
  return (
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none"' +
    ' stroke="currentColor" stroke-width="2.2" stroke-linecap="round"' +
    ` stroke-linejoin="round" aria-hidden="true">${type === "win" ? FLAME_PATHS : TREND_DOWN_PATHS}</svg>`
  );
}

export function mountStreakBadge(card: HTMLElement, nickname: string, streak: Streak): void {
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
  anchor.insertAdjacentElement("afterend", host);
}

export function clearNickBadges(): void {
  document.querySelectorAll(`[${REGION_FLAG_ATTR}], [${STREAK_ATTR}]`).forEach((e) => e.remove());
}
