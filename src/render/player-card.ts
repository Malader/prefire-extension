import type {
  PlayerMapProfileResponse,
  ZoneFrequencyResponse,
} from "../shared/api-types";
import { aggMeterHtml } from "./agg-meter";
import { readOpeningAggression } from "../shared/profile-read";
import { escapeHtml } from "../shared/sanitize";
import { t } from "../shared/i18n";

/**
 * Build a DOM fragment for a player profile card (v2 layout).
 * Identity row is rendered separately by profile-overlay.ts.
 * This produces: stat-row, top-zones insight card.
 */
export function renderPlayerCard(profile: PlayerMapProfileResponse): DocumentFragment {
  const frag = renderPlayerInfo(profile);
  const zones = renderTopZones(profile);
  if (zones) frag.appendChild(zones);
  return frag;
}

/**
 * Compact player information as a stat row. Sample quality is already visible
 * in the figures themselves and in the profile-status line, so no separate
 * warning chips are rendered. Zones are rendered separately (renderTopZones) so
 * the scout panel can place them below the heatmaps.
 */
export function renderPlayerInfo(profile: PlayerMapProfileResponse): DocumentFragment {
  const frag = document.createDocumentFragment();

  // ───── 4-stat row ─────
  const statRow = document.createElement("div");
  statRow.className = "stat-row";
  const ar = readOpeningAggression(profile.aggression_profile);
  const conf = Number(profile.confidence_score);
  const agePretty = formatRelativeTime(profile.updated_at);
  statRow.innerHTML = `
    <div class="stat">
      <span class="stat-val">${profile.matches_used}<span class="stat-sub">/${profile.window_size}</span></span>
      <span class="stat-label">${escapeHtml(t("card.stat.matches"))}</span>
    </div>
    <div class="stat">
      <span class="stat-val orange">${Number.isFinite(conf) ? conf.toFixed(2) : escapeHtml(t("card.stat.na"))}</span>
      <span class="stat-label">${escapeHtml(t("card.stat.confidence"))}</span>
    </div>
    <div class="stat stat--agg">
      <span class="stat-val">${aggMeterHtml(ar, { size: "m" })}</span>
      <span class="stat-label">${escapeHtml(t("card.stat.aggression"))}</span>
    </div>
    <div class="stat">
      <span class="stat-val">${escapeHtml(agePretty)}</span>
      <span class="stat-label">${escapeHtml(t("card.stat.updated"))}</span>
    </div>
  `;
  frag.appendChild(statRow);
  return frag;
}

/** The "top opening zones" card, or null when there are no zones. */
export function renderTopZones(profile: PlayerMapProfileResponse): HTMLElement | null {
  const zones = extractZones(profile.opening_top_zones);
  if (zones.length === 0) return null;
  const card = document.createElement("div");
  card.className = "insight-card";
  const maxFreq = Math.max(...zones.map((z) => z.frequency), 0.001);
  const zonesHtml = zones
    .slice(0, 5)
    .map((z) => {
      const widthPct = Math.round((z.frequency / maxFreq) * 100);
      const freqPct = Math.round(z.frequency * 100);
      return `
        <div class="zone">
          <span class="zone-name">${escapeHtml(z.name)}</span>
          <div class="zone-bar"><div class="zone-bar-fill ct" style="width:${widthPct}%"></div></div>
          <span class="zone-val">${freqPct}%</span>
        </div>
      `;
    })
    .join("");
  card.innerHTML = `
    <h4>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--orange)" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 1118 0z"/><circle cx="12" cy="10" r="3"/></svg>
      ${escapeHtml(t("card.topZones"))}
    </h4>
    <div class="zone-list">${zonesHtml}</div>
  `;
  return card;
}

function extractZones(obj: Record<string, unknown>): ZoneFrequencyResponse[] {
  if (!obj || typeof obj !== "object") return [];
  const top = (obj as { top?: unknown }).top;
  if (Array.isArray(top)) {
    return top.filter(isZoneEntry);
  }
  // The seeded shape: { ct: [...], t: [...] }, flatten and dedupe by name.
  const ct = (obj as { ct?: unknown }).ct;
  const t = (obj as { t?: unknown }).t;
  if (Array.isArray(ct) || Array.isArray(t)) {
    const all: ZoneFrequencyResponse[] = [];
    if (Array.isArray(ct)) all.push(...ct.filter(isZoneEntry));
    if (Array.isArray(t)) all.push(...t.filter(isZoneEntry));
    return all.sort((a, b) => b.frequency - a.frequency);
  }
  // Fallback: dict of name -> {frequency, count}
  const out: ZoneFrequencyResponse[] = [];
  for (const [name, val] of Object.entries(obj)) {
    if (typeof val === "number") {
      out.push({ name, frequency: val, count: 0 });
    } else if (val && typeof val === "object" && "frequency" in val) {
      const v = val as { frequency: number; count?: number };
      out.push({ name, frequency: v.frequency, count: v.count ?? 0 });
    }
  }
  return out.sort((a, b) => b.frequency - a.frequency);
}

function isZoneEntry(v: unknown): v is ZoneFrequencyResponse {
  return (
    !!v &&
    typeof v === "object" &&
    typeof (v as ZoneFrequencyResponse).name === "string" &&
    typeof (v as ZoneFrequencyResponse).frequency === "number"
  );
}

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "—";
  const diff = Math.max(0, Date.now() - t);
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return `${d}d`;
}
