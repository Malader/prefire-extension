export const LANGUAGES = [
  { code: "de", nativeLabel: "Deutsch" },
  { code: "en", nativeLabel: "English" },
  { code: "nl", nativeLabel: "Nederlands" },
  { code: "vi", nativeLabel: "Tiếng Việt" },
  { code: "tr", nativeLabel: "Türkçe" },
  { code: "es", nativeLabel: "español" },
  { code: "fr", nativeLabel: "français" },
  { code: "it", nativeLabel: "italiano" },
  { code: "pl", nativeLabel: "polski" },
  { code: "pt-BR", nativeLabel: "português (Brasil)" },
  { code: "sv", nativeLabel: "svenska" },
  { code: "cs", nativeLabel: "čeština" },
  { code: "ru", nativeLabel: "русский" },
  { code: "uk", nativeLabel: "українська" },
  { code: "zh-CN", nativeLabel: "中文（中国）" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];
export const SOURCE_LANGUAGE: LanguageCode = "ru";
export const FALLBACK_LANGUAGE: LanguageCode = "en";

export function isLanguageCode(v: unknown): v is LanguageCode {
  return typeof v === "string" && LANGUAGES.some((l) => l.code === v);
}
