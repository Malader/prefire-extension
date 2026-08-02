// Read-time profile status helpers. The backend endpoint
// `GET /players/{id}/profiles/{map}` now ALWAYS returns HTTP 200 and assembles
// the profile on read, exposing `profile_status` + `pending_matches`. These
// pure helpers classify that response and build the honest Russian UI strings
// the overlays show for the "building"/"pending" states (shared so the room and
// profile overlays never drift). No DOM here, data in → data/string out.

import type { PlayerMapProfileResponse, ProfileStatus } from "./api-types";
import { t } from "./i18n";

export type { ProfileStatus };

export interface ProfilePresentation {
  status: ProfileStatus;
  /** True when there is a sample to draw. "building" splits into has-features
   *  (a small sample, rendered like ready) and no features yet (nothing to
   *  draw, so a placeholder is shown). */
  hasFeatures: boolean;
  matchesUsed: number;
  windowSize: number;
  /** Normalised pending count, always >= 0 (null → 0). */
  pending: number;
}

/** Subset of the profile response this classifier reads. */
type ProfileStatusFields = Pick<
  PlayerMapProfileResponse,
  "profile_status" | "matches_used" | "window_size" | "pending_matches"
>;

function toCount(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
}

/**
 * Classify a profile response into a presentation-ready status. Tolerates
 * older/demo payloads that predate `profile_status` by inferring it from
 * `matches_used`.
 */
export function readProfilePresentation(
  profile: ProfileStatusFields | null | undefined,
): ProfilePresentation {
  const matchesUsed = toCount(profile?.matches_used);
  const windowSize = toCount(profile?.window_size);
  const pending = profile?.pending_matches == null ? 0 : toCount(profile.pending_matches);
  const raw = profile?.profile_status;
  const status: ProfileStatus =
    raw === "ready" || raw === "building" || raw === "empty"
      ? raw
      : // Fallback for payloads without profile_status (demo / older backend).
        matchesUsed >= 5
        ? "ready"
        : matchesUsed > 0
          ? "building"
          : "empty";
  return { status, hasFeatures: matchesUsed > 0, matchesUsed, windowSize, pending };
}

// ─── UI strings (localised via i18n; pluralisation via Intl.PluralRules) ──────

/** Body text for the "profile is being built" placeholder (building, with no
 *  features yet). */
export function pendingPlaceholderText(pending: number): string {
  return t("profile.pendingProcessing", { n: pending });
}

/**
 * A small honest progress line for a profile that has features:
 *   - building → how many matches of the window are in, plus how many are still
 *                being processed;
 *   - ready    → the pending count only, and only when it is above zero.
 * Returns null when there is nothing worth saying.
 */
export function profileProgressLine(pres: ProfilePresentation): string | null {
  if (pres.status === "building") {
    let s = t("profile.progressBuilding", {
      used: pres.matchesUsed,
      window: pres.windowSize,
    });
    if (pres.pending > 0) s += ` · ${pendingPlaceholderText(pres.pending)}`;
    return s;
  }
  if (pres.status === "ready" && pres.pending > 0) {
    return pendingPlaceholderText(pres.pending);
  }
  return null;
}
