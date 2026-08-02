/**
 * "AVG ELO" badges in the match header: a translucent pill holding a level ring
 * derived from the AVERAGE ELO, a caption and the number, placed SYMMETRICALLY
 * with the left badge at the left edge of the header and the right one at the
 * right edge, both vertically centred. They are positioned absolutely inside
 * the CONTAINER SHARED by the two team names, because FACEIT's header is not
 * single-line and an inline insertion next to the name dropped the right badge
 * onto the next line.
 *
 * The data comes from match/v2 (fetchMatchTeamElo) with no DOM scraping, so the
 * badges also work on the scoreboard page where the roster with ELO is not on
 * screen. Anchors are resolved LAZILY per pass and only while a badge is
 * missing, since FACEIT's re-renders drop badges and invalidate old nodes.
 */

import { t } from "../../shared/i18n";
import { escapeHtml } from "../../shared/sanitize";
import { LEVEL_RING_CSS, levelRingHtml } from "../../render/level-ring";
import { TEAM_ELO_ATTR } from "../shared/injected-attrs";
import { levelForElo } from "./team-aggregate";

export { TEAM_ELO_ATTR };

// A translucent black pill, a 34px level icon, an "Avg Elo" caption in caps and
// the number at 18px/700.
const CSS = `
:host { all: initial; }
.te {
  color:#fff; pointer-events:auto; -webkit-user-select:none; user-select:none;
  white-space:nowrap; background:#0000008c; border-radius:8px;
  flex-direction:row; justify-content:center; align-items:center; gap:8px;
  padding:8px 12px; display:inline-flex;
  font-family:'Play',system-ui,sans-serif;
  -webkit-font-smoothing:antialiased;
}
.te .col { flex-direction:column; align-items:flex-start; gap:1px; display:flex; }
.te .l {
  letter-spacing:.04em; text-transform:uppercase; color:#ffffff8c;
  font-size:9px; font-weight:700; line-height:11px;
}
.te .v { font-size:18px; font-weight:700; line-height:22px; font-variant-numeric:tabular-nums; }
${LEVEL_RING_CSS}
/* The level icon in the badge is 34px. */
.te .lvl-ring--m { width:34px; height:34px; }
.te .lvl-ring--m svg { width:34px; height:34px; }
.te .lvl-ring--m .lvl-ring__n { font-size:13px; }
`;

/** The common ancestor of both team names, inside which the badges are
 *  positioned absolutely. Height-bounded: an "ancestor" the size of the page
 *  means the names live in unrelated blocks and symmetry against it would be
 *  meaningless. */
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
  /** Find the CURRENT team-name elements (leaf nodes with the exact text). */
  resolveNames: () => { name1: HTMLElement | null; name2: HTMLElement | null };
  /** Overview fallback: the faction's first roster row, with the badge placed
   *  above it, used when the header has no shared name container. */
  fallbackRow?: (faction: "faction1" | "faction2") => HTMLElement | null;
}

function buildBadgeHost(
  faction: "faction1" | "faction2",
  s: TeamEloSummaryLike,
): HTMLElement {
  const host = document.createElement("span");
  host.setAttribute(TEAM_ELO_ATTR, faction);
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = CSS;
  const plate = document.createElement("span");
  plate.className = "te";
  plate.setAttribute("title", t("team.eloTitle", { known: s.known, total: s.size }));
  // The level ring is derived FROM THE AVERAGE ELO rather than from the average
  // of level numbers: the latter showed level 9 next to 2100+ ELO and read as a
  // bug.
  plate.innerHTML =
    `${levelRingHtml(levelForElo(s.avg), "m")}` +
    `<span class="col"><span class="l">${escapeHtml(t("team.eloBadgeLabel"))}</span>` +
    `<span class="v">${escapeHtml(s.avg.toLocaleString("en-US"))}</span></span>`;
  shadow.append(style, plate);
  return host;
}

/**
 * (Re)inject the two badges. Idempotent per faction: a connected badge is
 * left alone. Returns how many badges were mounted on this pass.
 */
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
  // Symmetric mode only when BOTH names are visible and share one compact
  // container: the badges are then absolute at the left and right edges,
  // vertically centred.
  const container =
    name1?.isConnected && name2?.isConnected ? commonAncestor(name1, name2) : null;
  if (container) {
    const pos = getComputedStyle(container).position;
    // happy-dom returns "" instead of "static"; both mean "not positioned".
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
    // Fallback: above the faction's first roster row, on the room overview
    // only. isConnected, not just parentElement: a node removed as part of a
    // detached subtree keeps its parentElement link.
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
