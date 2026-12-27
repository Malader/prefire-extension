export const TIERS: Readonly<Record<string, readonly [number, number, number]>> = {
  winrate: [45, 60, 70],
  kills: [12, 18, 21],
  kd: [0.85, 1.15, 1.35],
  kr: [0.62, 0.78, 0.92],
  adr: [65, 85, 95],
  rws: [8, 10.5, 12],
  rating: [0.95, 1.1, 1.2],
};

export type TierMetric = keyof typeof TIERS;

export function tierClass(metric: TierMetric, value: number): string {
  const tier = TIERS[metric];
  if (!tier) return "";
  const [bad, plain, good] = tier;
  if (value < bad) return " rs-bad";
  if (value < plain) return "";
  if (value < good) return " rs-good";
  return " rs-best";
}

export function tierScore(metric: TierMetric, value: number): number {
  const tier = TIERS[metric];
  if (!tier) return 1;
  const [bad, plain, good] = tier;
  if (value < bad) return 0;
  if (value < plain) return 1;
  if (value < good) return 2;
  return 3;
}

export function spreadClass(percent: number): string {
  if (percent < 15) return " rs-good";
  if (percent < 30) return " rs-warn";
  return " rs-bad";
}
