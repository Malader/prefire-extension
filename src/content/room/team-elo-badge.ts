import { t } from "../../shared/i18n";
import { escapeHtml } from "../../shared/sanitize";
import { LEVEL_RING_CSS, levelRingHtml } from "../../render/level-ring";
import { TEAM_ELO_ATTR } from "../shared/injected-attrs";
import { levelForElo } from "./team-aggregate";
import { FONT_SANS } from "../../shared/fonts";

export { TEAM_ELO_ATTR };
const CSS = `
:host { all: initial; }
.te {
  color:#fff; pointer-events:auto; -webkit-user-select:none; user-select:none;
  white-space:nowrap; background:rgba(6,6,6,.72); border-radius:4px;
  flex-direction:row; justify-content:center; align-items:center; gap:8px;
  padding:8px 12px; display:inline-flex;
  font-family:${FONT_SANS};
  -webkit-font-smoothing:antialiased;
}
.te .col { flex-direction:column; align-items:flex-start; gap:1px; display:flex; }
.te .l {
  letter-spacing:.04em; text-transform:uppercase; color:#ccc;
  font-size:10px; font-weight:700; line-height:11px;
}
.te .v { font-size:18px; font-weight:700; line-height:22px; font-variant-numeric:tabular-nums; }
${LEVEL_RING_CSS}

.te .lvl-ring--m { width:34px; height:34px; }
.te .lvl-ring--m svg { width:34px; height:34px; }
.te .lvl-ring--m .lvl-ring__n { font-size:13px; }
@media (max-width: 1540px) {
  .te .lvl-ring--m { display:none; }
  .te { padding:5px 8px; }
  .te .v { font-size:15px; }
}
`;

const MAX_HEADER_HEIGHT_PX = 400;
const EDGE_OFFSET_PX = 16;

function commonAncestor(a: HTMLElement, b: HTMLElement): HTMLElement | null {
  let n: HTMLElement | null = a;
  while (n && !n.contains(b)) n = n.parentElement;
  if (!n || n === document.body || n === document.documentElement) return null;
  if (n.clientHeight > MAX_HEADER_HEIGHT_PX) return null;
  return n;
}

export interface TeamEloSummaryLike {
  avg: number;
  known: number;
  size: number;
}

export interface TeamEloApplyOptions {
  summaries: {
    faction1: TeamEloSummaryLike | null;
    faction2: TeamEloSummaryLike | null;
  };
  resolveNames: () => {
    name1: HTMLElement | null;
    name2: HTMLElement | null;
  };
  fallbackRow?: (faction: "faction1" | "faction2") => HTMLElement | null;
}

function buildBadgeHost(faction: "faction1" | "faction2", s: TeamEloSummaryLike): HTMLElement {
  const host = document.createElement("span");
  host.setAttribute(TEAM_ELO_ATTR, faction);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CSS;

  const plate = document.createElement("span");
  plate.className = "te";
  plate.setAttribute("title", t("team.eloTitle", { known: s.known, total: s.size }));
  plate.innerHTML =
    `${levelRingHtml(levelForElo(s.avg), "m")}` +
    `<span class="col"><span class="l">${escapeHtml(t("team.eloBadgeLabel"))}</span>` +
    `<span class="v">${escapeHtml(s.avg.toLocaleString("en-US"))}</span></span>`;
  shadow.append(style, plate);
  return host;
}

export function applyTeamEloBadges(opts: TeamEloApplyOptions): number {
  let mounted = 0;
  const missing = (["faction1", "faction2"] as const).filter((faction) => {
    if (!opts.summaries[faction]) return false;
    const existing = document.querySelector(`[${TEAM_ELO_ATTR}="${faction}"]`);
    if (existing?.isConnected) return false;
    existing?.remove();
    return true;
  });
  if (missing.length === 0) return 0;
  const { name1, name2 } = opts.resolveNames();
  const container = name1?.isConnected && name2?.isConnected ? commonAncestor(name1, name2) : null;
  if (container) {
    const pos = getComputedStyle(container).position;
    if (!pos || pos === "static") container.style.position = "relative";
  }
  for (const faction of missing) {
    const s = opts.summaries[faction]!;
    if (container) {
      const host = buildBadgeHost(faction, s);
      host.style.position = "absolute";
      host.style.top = "50%";
      host.style.transform = "translateY(-50%)";
      host.style.zIndex = "6";
      if (faction === "faction1") host.style.left = `${EDGE_OFFSET_PX}px`;
      else host.style.right = `${EDGE_OFFSET_PX}px`;
      container.appendChild(host);
      mounted++;
      continue;
    }
    const row = opts.fallbackRow?.(faction) ?? null;
    if (!row || !row.isConnected || !row.parentElement) continue;
    const host = buildBadgeHost(faction, s);
    host.style.display = "block";
    host.style.margin = "0 0 6px";
    host.style.textAlign = "center";
    row.parentElement.insertBefore(host, row);
    mounted++;
  }
  return mounted;
}

export function clearTeamEloBadges(): void {
  document.querySelectorAll(`[${TEAM_ELO_ATTR}]`).forEach((e) => e.remove());
}
