// Helpers for reading values out of backend profile JSON blocks whose shape
// differs between sources: the live backend nests rates under
// aggression_profile.combined / .sides, while baked demo profiles keep a
// flat opening_aggression_rate key.

function numberOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Opening aggression 0..1 from an aggression_profile block (flat or nested). */
export function readOpeningAggression(
  aggressionProfile: Record<string, unknown> | null | undefined,
): number | null {
  if (!aggressionProfile || typeof aggressionProfile !== "object") return null;
  const flat = numberOrNull(
    (aggressionProfile as Record<string, unknown>).opening_aggression_rate,
  );
  if (flat != null) return flat;
  const combined = (aggressionProfile as Record<string, unknown>).combined;
  if (combined && typeof combined === "object") {
    return numberOrNull(
      (combined as Record<string, unknown>).opening_aggression_rate,
    );
  }
  return null;
}
