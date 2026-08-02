// Vitest bootstrap (runs before every test file, see vite.config.ts
// `test.setupFiles`).
//
// Pin the browser language to Russian so i18n auto-detection resolves to the
// SOURCE_LANGUAGE (ru) in the test environment. Without this, happy-dom's
// default navigator.language ("en-US") would make detectLanguage() return "en",
// and any content entry point / options page that calls
// setLanguage(resolveLanguage(...)) on boot would flip the UI to English,
// breaking the many tests that assert exact Russian strings. Individual i18n
// tests override navigator locally when they need to exercise detection.
try {
  Object.defineProperty(navigator, "languages", {
    value: ["ru-RU", "ru"],
    configurable: true,
  });
  Object.defineProperty(navigator, "language", {
    value: "ru-RU",
    configurable: true,
  });
} catch {
  /* some environments freeze navigator, the ru default still holds anyway */
}

export {};
