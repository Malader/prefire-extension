import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DISCORD_URL,
  GITHUB_URL,
  SITE_URL,
  TELEGRAM_URL,
} from "../../src/shared/constants";

// Rail footer (bottom-left of the options page): the permanent site link plus
// the Discord/Telegram/GitHub icons. Hrefs come from shared/constants.ts, and
// the Discord icon follows DISCORD_URL in both directions: an invite makes it a
// normal link, an empty constant a non-clickable "coming soon" stub rather than
// a dead link.

// Vitest runs with the project root as cwd (vite.config.ts lives there).
const OPTIONS_HTML = readFileSync(
  join(process.cwd(), "src/options/options.html"),
  "utf8",
);

function mountOptionsDom(): void {
  const body = /<body>([\s\S]*)<\/body>/.exec(OPTIONS_HTML)?.[1] ?? "";
  document.body.innerHTML = body
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<link[^>]*>/g, "");
}

function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: "test-extension",
      // update_url present → "store install" → the dev zone stays hidden and
      // load() never pings the backend.
      getManifest: () => ({ version: "0.0.0-test", update_url: "https://example.test/crx" }),
      sendMessage: vi.fn(async (req: { kind: string }) => {
        if (req.kind === "get_settings")
          return {
            ok: true,
            // Fixed language so tooltip assertions don't depend on the
            // happy-dom navigator locale.
            data: { extensionEnabled: true, backendUrl: "https://backend.test", language: "ru" },
          };
        if (req.kind === "get_online") return { ok: true, data: null };
        return { ok: true, data: undefined };
      }),
    },
    storage: {
      local: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
      },
    },
  };
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function importOptionsPage(): Promise<void> {
  // `#popup` keeps the embedded-drawer branch (ResizeObserver + postMessage)
  // out of the test, same as when the toolbar popup frames the page.
  window.location.hash = "#popup";
  vi.resetModules();
  await import("../../src/options/options");
  await tick(); // let load() finish (get_settings round-trip)
}

describe("options rail footer — site + community links", () => {
  beforeEach(async () => {
    mountOptionsDom();
    setupChrome();
    await importOptionsPage();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("site link opens SITE_URL in a new tab and shows the bare domain as text", () => {
    const link = document.querySelector<HTMLAnchorElement>("#site-link");
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe(SITE_URL);
    expect(link?.textContent).toBe(SITE_URL.replace(/^https?:\/\//, ""));
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toContain("noopener");
  });

  it("telegram icon links to TELEGRAM_URL in a new tab", () => {
    const link = document.querySelector<HTMLAnchorElement>("#telegram-link");
    expect(link).not.toBeNull();
    expect(TELEGRAM_URL).not.toBe("");
    expect(link?.getAttribute("href")).toBe(TELEGRAM_URL);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toContain("noopener");
  });

  it("github icon links to the public repo in a new tab", () => {
    const link = document.querySelector<HTMLAnchorElement>("#github-link");
    expect(link).not.toBeNull();
    expect(GITHUB_URL).not.toBe("");
    expect(link?.getAttribute("href")).toBe(GITHUB_URL);
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toContain("noopener");
    // Icon-only control: the tooltip doubles as its accessible name.
    expect(link?.getAttribute("title")).toBe("Исходный код на GitHub");
    expect(link?.getAttribute("aria-label")).toBe("Исходный код на GitHub");
  });

  it("discord icon follows DISCORD_URL: dead constant → disabled 'soon' stub, live → real link", () => {
    const link = document.querySelector<HTMLAnchorElement>("#discord-link");
    expect(link).not.toBeNull();
    if (DISCORD_URL) {
      expect(link?.getAttribute("href")).toBe(DISCORD_URL);
      expect(link?.classList.contains("is-soon")).toBe(false);
      expect(link?.getAttribute("title")).toBe("Наш Discord");
    } else {
      // No dead link: without an href the anchor is neither clickable nor
      // focusable, and the tooltip explains why.
      expect(link?.hasAttribute("href")).toBe(false);
      expect(link?.classList.contains("is-soon")).toBe(true);
      expect(link?.getAttribute("title")).toBe("Discord (скоро)");
    }
  });

  it("footer lives inside the rail so it pins to the sidebar's bottom-left", () => {
    const foot = document.querySelector(".opt-rail .opt-rail-foot");
    expect(foot).not.toBeNull();
    expect(foot?.querySelector("#site-link")).not.toBeNull();
    expect(foot?.querySelector("#discord-link")).not.toBeNull();
    expect(foot?.querySelector("#telegram-link")).not.toBeNull();
    expect(foot?.querySelector("#github-link")).not.toBeNull();
  });
});
