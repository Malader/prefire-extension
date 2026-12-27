import type { PlayerMapProfileResponse, ProfileStatus } from "./api-types";
import { t } from "./i18n";

export type { ProfileStatus };

export interface ProfilePresentation {
  status: ProfileStatus;
  hasFeatures: boolean;
  matchesUsed: number;
  windowSize: number;
  pending: number;
}

type ProfileStatusFields = Pick<
  PlayerMapProfileResponse,
  "profile_status" | "matches_used" | "window_size" | "pending_matches"
>;

function toCount(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : 0;
}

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
      : matchesUsed >= 5
        ? "ready"
        : matchesUsed > 0
          ? "building"
          : "empty";
  return { status, hasFeatures: matchesUsed > 0, matchesUsed, windowSize, pending };
}

export function pendingPlaceholderText(pending: number): string {
  return t("profile.pendingProcessing", { n: pending });
}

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
