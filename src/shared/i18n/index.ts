import {
  FALLBACK_LANGUAGE,
  isLanguageCode,
  LANGUAGES,
  SOURCE_LANGUAGE,
  type LanguageCode,
} from "./registry";
import { ru } from "./dictionaries/ru";
import { en } from "./dictionaries/en";
import { cs } from "./dictionaries/cs";
import { de } from "./dictionaries/de";
import { es } from "./dictionaries/es";
import { fr } from "./dictionaries/fr";
import { it } from "./dictionaries/it";
import { nl } from "./dictionaries/nl";
import { pl } from "./dictionaries/pl";
import { ptBR } from "./dictionaries/pt-br";
import { sv } from "./dictionaries/sv";
import { tr } from "./dictionaries/tr";
import { uk } from "./dictionaries/uk";
import { vi } from "./dictionaries/vi";
import { zhCN } from "./dictionaries/zh-cn";
import type { MessageKey } from "./keys";

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>;

export type Message = string | PluralForms;
export const DICTIONARIES: Record<LanguageCode, Record<MessageKey, Message>> = {
  cs,
  de,
  en,
  es,
  fr,
  it,
  nl,
  pl,
  "pt-BR": ptBR,
  ru,
  sv,
  tr,
  uk,
  vi,
  "zh-CN": zhCN,
};

let current: LanguageCode = SOURCE_LANGUAGE;

export function getLanguage(): LanguageCode {
  return current;
}

export function setLanguage(code: LanguageCode): void {
  if (isLanguageCode(code)) current = code;
}

function primarySubtag(tag: string): string {
  return tag.toLowerCase().replace(/_/g, "-").split("-")[0] ?? "";
}

export function detectLanguage(): LanguageCode {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const tags =
    nav?.languages && nav.languages.length > 0 ? nav.languages : nav?.language ? [nav.language] : [];
  for (const tag of tags) {
    const lower = String(tag).toLowerCase().replace(/_/g, "-");
    const exact = LANGUAGES.find((l) => l.code.toLowerCase() === lower);
    if (exact) return exact.code;
    const base = primarySubtag(lower);
    if (!base) continue;
    const hit = LANGUAGES.find((l) => primarySubtag(l.code) === base);
    if (hit) return hit.code;
  }
  return FALLBACK_LANGUAGE;
}

export function resolveLanguage(stored: unknown): LanguageCode {
  return isLanguageCode(stored) ? stored : detectLanguage();
}

function pickPlural(forms: PluralForms, lang: LanguageCode, n: number): string | undefined {
  const rule = new Intl.PluralRules(lang).select(n);
  return forms[rule] ?? forms.other;
}

function rawMessage(key: MessageKey, n: number): string {
  const order: LanguageCode[] = current === SOURCE_LANGUAGE ? [current] : [current, SOURCE_LANGUAGE];
  for (const lang of order) {
    const msg = DICTIONARIES[lang][key];
    if (msg === undefined) continue;
    if (typeof msg === "string") return msg;
    const picked = pickPlural(msg, lang, n);
    if (picked !== undefined) return picked;
  }
  return String(key);
}

function interpolate(text: string, params?: Record<string, string | number>): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = params[name];
    return v === undefined ? whole : String(v);
  });
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const n = Number(params?.n ?? 0);
  return interpolate(rawMessage(key, n), params);
}

export {
  LANGUAGES,
  SOURCE_LANGUAGE,
  FALLBACK_LANGUAGE,
  isLanguageCode,
  type LanguageCode,
} from "./registry";
export type { MessageKey } from "./keys";
