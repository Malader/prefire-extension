import type { PlayerMapProfileResponse, ZoneFrequencyResponse } from "../shared/api-types";
import { aggMeterHtml } from "./agg-meter";
import { readOpeningAggression } from "../shared/profile-read";
import { escapeHtml } from "../shared/sanitize";
import { t } from "../shared/i18n";
import { relTimeCompact } from "../shared/rel-time";

export function renderPlayerCard(profile: PlayerMapProfileResponse): DocumentFragment {
  const frag = renderPlayerInfo(profile);
  const zones = renderTopZones(profile);
  if (zones) frag.appendChild(zones);
  return frag;
}

export function renderPlayerInfo(profile: PlayerMapProfileResponse): DocumentFragment {
  const frag = document.createDocumentFragment();
  const statRow = document.createElement("div");
  statRow.className = "stat-row";

  const aggression = readOpeningAggression(profile.aggression_profile);
  const confidence = Number(profile.confidence_score);
  const agePretty = relTimeCompact(profile.last_match_at) || "—";
  statRow.innerHTML = `
    <div class="stat">
      <span class="stat-val">${profile.matches_used}<span class="stat-sub">/${profile.window_size}</span></span>
      <span class="stat-label">${escapeHtml(t("card.stat.matches"))}</span>
    </div>
    <div class="stat">
      <span class="stat-val orange">${Number.isFinite(confidence) ? confidence.toFixed(2) : escapeHtml(t("card.stat.na"))}</span>
      <span class="stat-label">${escapeHtml(t("card.stat.confidence"))}</span>
    </div>
    <div class="stat stat--agg">
      <span class="stat-val">${aggMeterHtml(aggression, { size: "m" })}</span>
      <span class="stat-label">${escapeHtml(t("card.stat.aggression"))}</span>
    </div>
    <div class="stat">
      <span class="stat-val">${escapeHtml(agePretty)}</span>
      <span class="stat-label">${escapeHtml(t("card.stat.lastMatch"))}</span>
    </div>
  `;
  frag.appendChild(statRow);
  return frag;
}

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
  const { top, ct, t: tZones } = obj;
  if (Array.isArray(top)) return top.filter(isZoneEntry);
  if (Array.isArray(ct) || Array.isArray(tZones)) {
    const all: ZoneFrequencyResponse[] = [];
    if (Array.isArray(ct)) all.push(...ct.filter(isZoneEntry));
    if (Array.isArray(tZones)) all.push(...tZones.filter(isZoneEntry));
    return all.sort((a, b) => b.frequency - a.frequency);
  }
  const out: ZoneFrequencyResponse[] = [];
  for (const [name, val] of Object.entries(obj)) {
    if (typeof val === "number") {
      out.push({ name, frequency: val, count: 0 });
    } else if (val && typeof val === "object" && "frequency" in val) {
      const v = val as {
        frequency: number;
        count?: number;
      };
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
