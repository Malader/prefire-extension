function numberOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function readOpeningAggression(
  aggressionProfile: Record<string, unknown> | null | undefined,
): number | null {
  if (!aggressionProfile || typeof aggressionProfile !== "object") return null;
  const flat = numberOrNull((aggressionProfile as Record<string, unknown>).opening_aggression_rate);
  if (flat != null) return flat;
  const combined = (aggressionProfile as Record<string, unknown>).combined;
  if (combined && typeof combined === "object") {
    return numberOrNull((combined as Record<string, unknown>).opening_aggression_rate);
  }
  return null;
}
