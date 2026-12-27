import { t } from "./i18n";

export interface RelTimeStrings {
  now: string;
  agoMin: string;
  agoHour: string;
  agoDay: string;
  agoWeek: string;
  agoMonth: string;
}

export function parseMoment(endTime: string | null | undefined): number | null {
  if (endTime == null) return null;
  const raw = String(endTime).trim();
  const num = Number(raw);
  const ms = raw !== "" && Number.isFinite(num) ? (num < 1e12 ? num * 1000 : num) : Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

export function isJustNow(endTime: string | null | undefined): boolean {
  const ms = parseMoment(endTime);
  return ms !== null && Date.now() - ms < 60000;
}

export function relTime(endTime: string, strings: RelTimeStrings): string {
  const ms = parseMoment(endTime);
  if (ms === null) return "";
  const fmt = (tpl: string, n: number): string => tpl.replace("{n}", String(n));
  const s = Math.floor(Math.max(0, Date.now() - ms) / 1000);
  if (s < 60) return strings.now;
  const m = Math.floor(s / 60);
  if (m < 60) return fmt(strings.agoMin, m);
  const h = Math.floor(m / 60);
  if (h < 24) return fmt(strings.agoHour, h);
  const d = Math.floor(h / 24);
  if (d < 7) return fmt(strings.agoDay, d);
  if (d < 30) return fmt(strings.agoWeek, Math.floor(d / 7));
  return fmt(strings.agoMonth, Math.floor(d / 30));
}

export function relTimeCompact(endTime: string | null | undefined): string {
  if (!endTime) return "";
  return relTime(endTime, {
    now: t("hwm.now"),
    agoMin: t("hwm.agoMin"),
    agoHour: t("hwm.agoHour"),
    agoDay: t("hwm.agoDay"),
    agoWeek: t("hwm.agoWeek"),
    agoMonth: t("hwm.agoMonth"),
  });
}
