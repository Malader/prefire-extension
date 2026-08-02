// Single source of truth for the available UI languages.
//
// Extensibility rule: adding a language is exactly two edits,
//   (1) append an entry here,
//   (2) add a `dictionaries/<code>.ts` translation.
// Everything else (the options dropdown, auto-detection, stored-value
// validation) reads this registry and picks the new language up automatically.

export const LANGUAGES = [
  { code: "ru", nativeLabel: "Русский" },
  { code: "en", nativeLabel: "English" },
] as const;

/** Union of the registered language codes ("ru" | "en", widens itself). */
export type LanguageCode = (typeof LANGUAGES)[number]["code"];

/**
 * Language the message keys and their default values are authored in. `t()`
 * falls back to this dictionary for any key missing from the active language,
 * and the module default before setLanguage() runs is this code, which is why
 * the pure renderer unit tests (asserting Russian strings) pass unchanged.
 */
export const SOURCE_LANGUAGE: LanguageCode = "ru";

/** Auto-detection fallback when the browser language matches no registry code. */
export const FALLBACK_LANGUAGE: LanguageCode = "en";

/** Type guard: is `v` one of the registered language codes? */
export function isLanguageCode(v: unknown): v is LanguageCode {
  return typeof v === "string" && LANGUAGES.some((l) => l.code === v);
}
