import { afterEach, describe, expect, it } from "vitest";
import {
  detectLanguage,
  getLanguage,
  resolveLanguage,
  setLanguage,
  t,
} from "../../src/shared/i18n";
import { pendingPlaceholderText } from "../../src/shared/profile-status";
import { aggMeterHtml } from "../../src/render/agg-meter";
import { buildReplayUrl } from "../../src/render/replay-launcher";

function setNavigatorLanguages(langs: string[]): void {
  Object.defineProperty(navigator, "languages", { value: langs, configurable: true });
  Object.defineProperty(navigator, "language", { value: langs[0] ?? "", configurable: true });
}

describe("detectLanguage / resolveLanguage (registry-driven)", () => {
  afterEach(() => {
    setLanguage("ru");
    setNavigatorLanguages(["ru-RU", "ru"]); // restore the tests/setup.ts default
  });

  it("detects ru from a ru-* browser tag", () => {
    setNavigatorLanguages(["ru-RU", "en-US"]);
    expect(detectLanguage()).toBe("ru");
  });

  it("detects en from an en-* browser tag", () => {
    setNavigatorLanguages(["en-GB"]);
    expect(detectLanguage()).toBe("en");
  });

  it("falls back to en (FALLBACK_LANGUAGE) for an unregistered language", () => {
    setNavigatorLanguages(["de-DE", "fr-FR"]);
    expect(detectLanguage()).toBe("en");
  });

  it("takes the first matching registry code across the languages list", () => {
    setNavigatorLanguages(["de", "ru", "en"]);
    expect(detectLanguage()).toBe("ru");
  });

  it("resolveLanguage honours a valid stored code over detection", () => {
    setNavigatorLanguages(["en-US"]);
    expect(resolveLanguage("ru")).toBe("ru");
    expect(resolveLanguage("en")).toBe("en");
  });

  it("resolveLanguage falls back to detection for undefined/garbage", () => {
    setNavigatorLanguages(["en-US"]);
    expect(resolveLanguage(undefined)).toBe("en");
    expect(resolveLanguage("xx")).toBe("en");
    setNavigatorLanguages(["ru"]);
    expect(resolveLanguage(null)).toBe("ru");
  });
});

describe("t() interpolation + plurals", () => {
  afterEach(() => setLanguage("ru"));

  it("interpolates named params in RU and EN", () => {
    setLanguage("ru");
    expect(t("room.empty.noPlayerInfo", { name: "Nomad" })).toBe(
      "Нет информации об игроке: Nomad",
    );
    setLanguage("en");
    expect(t("room.empty.noPlayerInfo", { name: "Nomad" })).toBe(
      "No info on this player: Nomad",
    );
  });

  it("pluralises RU (one / few / many) via Intl.PluralRules", () => {
    setLanguage("ru");
    expect(t("replay.matchesCount", { n: 1 })).toBe("1 матч");
    expect(t("replay.matchesCount", { n: 3 })).toBe("3 матча");
    expect(t("replay.matchesCount", { n: 5 })).toBe("5 матчей");
    expect(t("replay.matchesCount", { n: 21 })).toBe("21 матч");
  });

  it("pluralises EN (one / other)", () => {
    setLanguage("en");
    expect(t("replay.matchesCount", { n: 1 })).toBe("1 match");
    expect(t("replay.matchesCount", { n: 2 })).toBe("2 matches");
  });

  it("getLanguage tracks setLanguage; an unknown code is a no-op", () => {
    setLanguage("en");
    expect(getLanguage()).toBe("en");
    setLanguage("zz" as never);
    expect(getLanguage()).toBe("en");
  });
});

describe("renderers follow the active language", () => {
  afterEach(() => setLanguage("ru"));

  it("aggMeterHtml renders the localised band word after setLanguage('en')", () => {
    setLanguage("ru");
    expect(aggMeterHtml(0.6, { showWord: true })).toContain("агрессивный");
    setLanguage("en");
    const html = aggMeterHtml(0.6, { showWord: true });
    expect(html).toContain("aggressive");
    expect(html).not.toContain("агрессивный");
  });

  it("pendingPlaceholderText localises and pluralises", () => {
    setLanguage("ru");
    expect(pendingPlaceholderText(2)).toBe("ещё 2 матча в обработке");
    setLanguage("en");
    expect(pendingPlaceholderText(1)).toBe("1 more match processing");
    expect(pendingPlaceholderText(2)).toBe("2 more matches processing");
  });
});

describe("buildReplayUrl lang contract", () => {
  it("appends &lang= when provided and omits it otherwise", () => {
    const withLang = buildReplayUrl({
      backendBase: "http://x",
      player: "Nomad",
      map: "mirage",
      lang: "en",
    });
    expect(new URL(withLang!).searchParams.get("lang")).toBe("en");

    const noLang = buildReplayUrl({ backendBase: "http://x", player: "Nomad", map: "mirage" });
    expect(new URL(noLang!).searchParams.has("lang")).toBe(false);
  });
});
