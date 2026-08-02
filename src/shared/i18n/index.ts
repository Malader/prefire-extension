// Synchronous, dependency-free i18n runtime for the extension UI.
//
// `t(key, params?)` reads the module-level `current` language and returns a
// finished string, renders never await a promise. `current` starts at
// SOURCE_LANGUAGE (ru) so pure renderers keep producing the source strings
// until a content entry point calls setLanguage() from the stored/auto-detected
// language (see content/shared/language-gate.ts).

import {
  FALLBACK_LANGUAGE,
  isLanguageCode,
  LANGUAGES,
  SOURCE_LANGUAGE,
  type LanguageCode,
} from "./registry";
import { ru } from "./dictionaries/ru";
import { en } from "./dictionaries/en";
import type { MessageKey } from "./keys";

/** Plural variants keyed by the CLDR plural category (one/few/many/other/…). */
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>>;

/** A dictionary value: a flat string, or a set of plural forms selected by `n`. */
export type Message = string | PluralForms;

const DICTIONARIES: Record<LanguageCode, Record<MessageKey, Message>> = { ru, en };

/** Active language. Module-scoped so `t()` stays synchronous. */
let current: LanguageCode = SOURCE_LANGUAGE;

export function getLanguage(): LanguageCode {
  return current;
}

/** Switch the active language. No-op when `code` is not a registered code. */
export function setLanguage(code: LanguageCode): void {
  if (isLanguageCode(code)) current = code;
}

/**
 * Best-effort language from the browser: the first `navigator.languages` (or
 * `navigator.language`) tag whose prefix matches a registry code, else the
 * auto-detection fallback. The "ru-* → ru, else en" rule falls out of the
 * `[ru, en]` registry automatically; adding `de` makes `de-*` resolve on its own.
 */
export function detectLanguage(): LanguageCode {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const tags =
    nav?.languages && nav.languages.length > 0
      ? nav.languages
      : nav?.language
        ? [nav.language]
        : [];
  for (const tag of tags) {
    const lower = String(tag).toLowerCase();
    const hit = LANGUAGES.find((l) => lower.startsWith(l.code));
    if (hit) return hit.code;
  }
  return FALLBACK_LANGUAGE;
}

/**
 * Resolve a stored settings value into an effective language: a valid stored
 * code wins; anything else (undefined = "auto") falls back to auto-detection.
 */
export function resolveLanguage(stored: unknown): LanguageCode {
  return isLanguageCode(stored) ? stored : detectLanguage();
}

function pickPlural(forms: PluralForms, lang: LanguageCode, n: number): string | undefined {
  const rule = new Intl.PluralRules(lang).select(n);
  return forms[rule] ?? forms.other;
}

/** Raw (un-interpolated) message for a key, walking current → source → key. */
function rawMessage(key: MessageKey, n: number): string {
  const order: LanguageCode[] =
    current === SOURCE_LANGUAGE ? [current] : [current, SOURCE_LANGUAGE];
  for (const lang of order) {
    const msg = DICTIONARIES[lang][key];
    if (msg === undefined) continue;
    if (typeof msg === "string") return msg;
    const picked = pickPlural(msg, lang, n);
    if (picked !== undefined) return picked;
  }
  if (import.meta.env?.DEV) {
    console.warn(`[prefire] missing i18n key: ${String(key)}`);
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

/**
 * Translate `key` in the active language. `{name}` placeholders are filled from
 * `params`; a plural message is selected via `Intl.PluralRules(current)` on
 * `params.n` (fallback `other` → source language → the key itself).
 */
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
