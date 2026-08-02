// Regression: switching the UI language must re-localise the settings drawer
// IN PLACE, never tear it down. The launcher used to stop()+start() on a live
// language change, which destroyed the open drawer (the extension "closed
// itself" the moment you picked a language). SettingsPanel.relocalize() is the
// in-place path the launcher now calls instead.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSettingsPanel, type SettingsPanel } from "../../src/content/launcher/settings-panel";
import { SETTINGS_HOST_ID } from "../../src/content/shared/injected-attrs";
import { setLanguage, t } from "../../src/shared/i18n";

function drawerShadow(): ShadowRoot {
  const host = document.getElementById(SETTINGS_HOST_ID);
  if (!host?.shadowRoot) throw new Error("drawer host not mounted");
  return host.shadowRoot;
}

describe("settings drawer i18n", () => {
  let panel: SettingsPanel;

  beforeEach(() => {
    setLanguage("ru");
    (globalThis as unknown as { chrome: unknown }).chrome = {
      runtime: {
        id: "test-extension",
        getURL: (p: string) => `chrome-extension://test/${p}`,
      },
    };
    panel = createSettingsPanel();
  });

  afterEach(() => {
    panel.destroy();
    setLanguage("ru");
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
    document.body.innerHTML = "";
  });

  it("re-localises header, close button and frame title in place, staying open", () => {
    panel.open();
    expect(panel.isOpen()).toBe(true);

    const shadow = drawerShadow();
    const suffix = shadow.querySelector(".pf-title-suffix")!;
    const closeBtn = shadow.querySelector(".pf-close")!;
    const frame = shadow.querySelector<HTMLIFrameElement>(".pf-frame")!;
    expect(suffix.textContent).toBe("Настройки");
    const srcBefore = frame.src;

    // User picks English → language-gate flips the language and asks the drawer
    // to re-localise. The drawer must NOT close and must NOT reload its frame.
    setLanguage("en");
    panel.relocalize();

    expect(panel.isOpen()).toBe(true);
    expect(suffix.textContent).toBe("Settings");
    expect(closeBtn.getAttribute("aria-label")).toBe(t("common.close"));
    expect(frame.title).toBe(t("launcher.settingsTitle"));
    expect(frame.src).toBe(srcBefore); // same frame, no reload
  });
});

describe("language picker label", () => {
  afterEach(() => setLanguage("ru"));

  it("shows a single language word, not the bilingual pair", () => {
    setLanguage("ru");
    expect(t("options.language.title")).toBe("Язык");
    setLanguage("en");
    expect(t("options.language.title")).toBe("Language");
  });
});
