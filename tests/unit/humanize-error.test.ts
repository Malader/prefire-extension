import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { humanizeError } from "../../src/shared/humanize-error";
import { mountProfileOverlay } from "../../src/content/profile/profile-overlay";

// Raw technical error text ("... failed: 500 Internal Server Error", "Failed to
// fetch", context_invalidated) never reaches the DOM: every render point puts it
// through humanizeError, and the detail goes only to console.warn.

describe("humanizeError — mapping", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps backend-api 5xx throws to «Сервис недоступен»", () => {
    expect(humanizeError("getPlayerProfile failed: 500 Internal Server Error")).toBe(
      "Сервис недоступен, попробуй позже.",
    );
    expect(humanizeError("listMaps failed: 503 Service Unavailable")).toBe(
      "Сервис недоступен, попробуй позже.",
    );
  });

  it("maps 404-classes to «не найден»", () => {
    expect(humanizeError("player lookup failed: 404 Not Found")).toBe("Данные не найдены.");
    expect(humanizeError("PROFILE_NOT_FOUND")).toBe("Профиль не найден.");
  });

  it("maps network failures to «Сервис недоступен»", () => {
    expect(humanizeError("Failed to fetch")).toBe("Сервис недоступен, попробуй позже.");
    expect(humanizeError(new Error("signal timed out"))).toBe(
      "Сервис недоступен, попробуй позже.",
    );
  });

  it("maps a dead extension context to «обнови страницу»", () => {
    expect(humanizeError("extension_context_invalidated")).toBe(
      "Расширение обновилось, обнови страницу.",
    );
    expect(humanizeError(new Error("Extension context invalidated."))).toBe(
      "Расширение обновилось, обнови страницу.",
    );
  });

  it("falls back to a generic Russian message and never echoes the raw text", () => {
    const out = humanizeError("weird internal blob #42");
    expect(out).toBe("Что-то пошло не так, попробуй позже.");
    expect(out).not.toContain("blob");
  });

  it("logs the raw detail to console.warn", () => {
    humanizeError("getPlayerProfile failed: 500 Internal Server Error");
    expect(console.warn).toHaveBeenCalledWith(
      "[prefire] error:",
      "getPlayerProfile failed: 500 Internal Server Error",
    );
  });
});

// ─── DOM-level: the profile overlay error path renders ONLY humanized text ───

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

async function waitFor<T>(get: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 40; i++) {
    const v = get();
    if (v) return v;
    await tick();
  }
  throw new Error("waitFor timed out");
}

/** Collect all text by walking childNodes (happy-dom's TreeWalker is a no-op). */
function collectText(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  let out = "";
  for (const child of Array.from(node.childNodes)) out += collectText(child);
  return out;
}

function setupChrome(profileError: string): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      id: "test-extension",
      sendMessage: async (req: { kind: string; nickname?: string }) => {
        switch (req.kind) {
          case "get_player_id_by_nickname":
            return { ok: true, data: { player_id: "pid-1", nickname: req.nickname } };
          case "list_maps":
            return { ok: true, data: { maps: [{ name: "Mirage", has_radar: true }] } };
          case "get_player_profile":
            return { ok: false, error: profileError };
          default:
            return { ok: true, data: undefined };
        }
      },
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => undefined,
      },
    },
  };
}

describe("profile overlay — raw error text never reaches the DOM", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("renders the humanized message for a 500 profile error", async () => {
    setupChrome("getPlayerProfile failed: 500 Internal Server Error");
    const shell = await mountProfileOverlay("Nomad");
    await waitFor(() => shell.body.querySelector(".empty-state.error"));

    const text = collectText(shell.body);
    expect(text).toContain("Не удалось загрузить");
    expect(text).toContain("Сервис недоступен, попробуй позже.");
    expect(text).not.toContain("failed:");
    expect(text).not.toContain("Internal Server Error");
    expect(text).not.toContain("getPlayerProfile");

    shell.destroy();
  });
});
