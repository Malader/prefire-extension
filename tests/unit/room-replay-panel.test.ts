import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mountRoomReplayPanel,
  VIEWER_MSG_SOURCE,
  LEGACY_VIEWER_MSG_SOURCE,
} from "../../src/content/room/room-replay-panel";
import { REPLAY_PANEL_ATTR } from "../../src/content/shared/injected-attrs";

// Minimal chrome stub: resolveBackendUrl falls back to the default URL even if
// storage throws, and ping_backend resolves "reachable" so showServiceError
// doesn't tear the iframe down during the test.
function setupChrome(): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local: { get: async () => ({}) } },
    // `id` present = live context (an orphaned script has no runtime.id).
    runtime: { id: "test-extension", sendMessage: async () => ({ ok: true, data: true }) },
  };
}

// happy-dom really tries to navigate an iframe the moment its src is set (it
// hits 127.0.0.1:8000, fails, and fires an error event that tears the iframe
// down mid-test). Neutralise the src setter for iframes so the element stays
// inert, we're testing the reveal/hide logic, not real navigation. Every
// assigned src is recorded in `capturedSrcs` so tests can assert the viewer URL
// the panel would have loaded.
let capturedSrcs: string[] = [];
function neutraliseIframeSrc(): void {
  capturedSrcs = [];
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string, opts?: unknown) => {
    const el = realCreate(tag, opts as ElementCreationOptions);
    if (String(tag).toLowerCase() === "iframe") {
      Object.defineProperty(el, "src", {
        configurable: true,
        get: () => "",
        set: (v: unknown) => {
          capturedSrcs.push(String(v));
        },
      });
    }
    return el;
  }) as typeof document.createElement);
}

function tick(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

function panelHost(): HTMLElement {
  return document.querySelector<HTMLElement>(`[${REPLAY_PANEL_ATTR}]`)!;
}

function bodyIframe(host: HTMLElement): HTMLIFrameElement | null {
  return host.shadowRoot?.querySelector<HTMLIFrameElement>(".body iframe") ?? null;
}

// renderIframe only runs once resolveBackendUrl() resolves, so poll a few
// macrotasks for the iframe to appear instead of guessing a single delay.
async function waitForIframe(): Promise<HTMLIFrameElement> {
  for (let i = 0; i < 20; i++) {
    const frame = bodyIframe(panelHost());
    if (frame) return frame;
    await tick();
  }
  throw new Error("iframe never mounted");
}

// A message that genuinely came from this frame's own viewer window. The panel
// only trusts messages whose `source` is the frame's contentWindow. Defaults to
// the legacy source the backend viewer sends today.
function dispatchViewerMessage(
  frame: HTMLIFrameElement,
  status: "ready" | "error",
  source: string = LEGACY_VIEWER_MSG_SOURCE,
): void {
  const ev = new Event("message");
  (ev as unknown as { data: unknown; source: unknown }).data = {
    source,
    status,
  };
  (ev as unknown as { source: unknown }).source = frame.contentWindow;
  window.dispatchEvent(ev);
}

// A message carrying our shape but from some OTHER window (a stale frame or a
// foreign widget). The panel must ignore it.
function dispatchForeignMessage(status: "ready" | "error"): void {
  const ev = new Event("message");
  (ev as unknown as { data: unknown }).data = { source: LEGACY_VIEWER_MSG_SOURCE, status };
  (ev as unknown as { source: unknown }).source = {}; // not the frame's window
  window.dispatchEvent(ev);
}

describe("room replay panel — never flashes the raw iframe", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    setupChrome();
    neutraliseIframeSrc();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("keeps the iframe hidden until the viewer signals it rendered", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("Nomad");
    const frame = await waitForIframe();

    // The browser paints its OWN connection-refused / error page inside an
    // iframe while it loads. So the iframe must start hidden, otherwise that
    // page flashes through before our async guards swap in a clean state.
    expect(frame.classList.contains("loading")).toBe(true);

    // Once the viewer confirms it has painted, reveal it.
    dispatchViewerMessage(frame, "ready");
    expect(frame.classList.contains("loading")).toBe(false);

    panel.destroy();
  });

  it("reveals the iframe when the viewer reports its own (clean) error state", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("Nomad");
    const frame = await waitForIframe();

    expect(frame.classList.contains("loading")).toBe(true);
    // The viewer loaded but has no data, it shows its OWN dark "нет данных"
    // overlay, which is fine to reveal (it's clean, not the browser's page).
    dispatchViewerMessage(frame, "error");
    expect(frame.classList.contains("loading")).toBe(false);

    panel.destroy();
  });

  it("also accepts the canonical prefire-replay source (forward-compat for the backend rename)", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("Nomad");
    const frame = await waitForIframe();

    expect(frame.classList.contains("loading")).toBe(true);
    // When the backend viewer switches its postMessage source to the canonical
    // name, the panel must still reveal, without dropping the legacy value.
    dispatchViewerMessage(frame, "ready", VIEWER_MSG_SOURCE);
    expect(frame.classList.contains("loading")).toBe(false);

    panel.destroy();
  });

  // The backend resolves `player=` against a nickname that goes stale when the
  // player renames on FACEIT; the GUID doesn't. So the viewer URL must carry
  // the GUID when the caller knows it, while the header keeps the visible nick.
  it("puts the FACEIT GUID into the viewer URL and keeps the nickname as the label", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("brainr00t", { playerId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" });
    await waitForIframe();

    expect(capturedSrcs.length).toBeGreaterThan(0);
    const u = new URL(capturedSrcs[0]);
    expect(u.pathname).toBe("/replay");
    expect(u.searchParams.get("player")).toBe("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb");
    expect(u.searchParams.get("map")).toBe("mirage");

    const who = panelHost().shadowRoot!.querySelector<HTMLElement>(".who")!;
    expect(who.textContent).toBe("brainr00t");

    panel.destroy();
  });

  it("falls back to the nickname in the viewer URL when no GUID is available", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("Nomad");
    await waitForIframe();

    expect(capturedSrcs.length).toBeGreaterThan(0);
    expect(new URL(capturedSrcs[0]).searchParams.get("player")).toBe("Nomad");

    panel.destroy();
  });

  // happy-dom's TreeWalker(SHOW_TEXT) returns nothing, collect text by walking
  // childNodes recursively (see repo test conventions).
  function collectText(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    let out = "";
    for (const child of Array.from(node.childNodes)) out += collectText(child);
    return out;
  }

  it("shows the 'map not supported' notice instead of the viewer on a non-beta map", async () => {
    const panel = mountRoomReplayPanel();
    panel.setRoomMap("de_dust2");
    panel.setRoster([
      { player_id: "p1", nickname: "Nomad", faction: "faction1" },
    ]);

    const body = panelHost().shadowRoot!.querySelector<HTMLElement>(".body")!;
    const noticeText = collectText(body);
    expect(noticeText).toContain("Dust2");
    expect(noticeText).toContain("пока не поддерживается");
    expect(noticeText).toContain("Mirage");

    // Clicking a player must not mount the viewer iframe, the notice stays.
    panel.showPlayer("Nomad", { playerId: "p1" });
    for (let i = 0; i < 10; i++) await tick();
    expect(bodyIframe(panelHost())).toBeNull();
    expect(collectText(body)).toContain("пока не поддерживается");
    expect(capturedSrcs.length).toBe(0);

    panel.destroy();
  });

  // onPlayers fires twice per room (phase-1 fast roster, then the phase-2
  // enriched batch a few seconds later). A user who closed the panel after
  // phase 1 must not have it forced back open by phase 2.
  it("stays closed when the roster refreshes after the user hit ✕", async () => {
    const panel = mountRoomReplayPanel();
    const roster = [
      { player_id: "a", nickname: "A", faction: "faction1" as const },
      { player_id: "b", nickname: "B", faction: "faction2" as const },
    ];
    const wrap = panelHost().shadowRoot!.querySelector<HTMLElement>(".wrap")!;

    panel.setRoster(roster); // phase 1, fast roster opens the panel
    expect(wrap.classList.contains("hidden")).toBe(false);

    panelHost().shadowRoot!.querySelector<HTMLButtonElement>(".close")!.click();
    expect(wrap.classList.contains("hidden")).toBe(true);

    panel.setRoster(roster); // phase 2, enriched roster must NOT re-open it
    expect(wrap.classList.contains("hidden")).toBe(true);

    panel.destroy();
  });

  it("keeps the normal viewer flow when the room picked a beta map", async () => {
    const panel = mountRoomReplayPanel();
    panel.setRoomMap("de_mirage");
    panel.showPlayer("Nomad");
    const frame = await waitForIframe();
    expect(frame).not.toBeNull();
    panel.destroy();
  });

  it("swaps a broken avatar image for the initial-letter fallback", async () => {
    const panel = mountRoomReplayPanel();
    panel.setRoster([
      {
        player_id: "p1",
        nickname: "kirunameda",
        faction: "faction1",
        avatar: "https://distribution.faceit-cdn.net/images/dead.jpg",
      },
    ]);

    const av = panelHost().shadowRoot!.querySelector<HTMLElement>(".pchip .av")!;
    const img = av.querySelector<HTMLImageElement>("img")!;
    expect(img).not.toBeNull();

    // The match API snapshots avatar URLs; re-uploaded avatars 400 on the CDN.
    img.dispatchEvent(new Event("error"));
    expect(av.querySelector("img")).toBeNull();
    expect(collectText(av)).toBe("K");

    panel.destroy();
  });

  it("shows the notice when the map arrives after a player was already open", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("Nomad");
    await waitForIframe();

    panel.setRoomMap("de_anubis");
    const body = panelHost().shadowRoot!.querySelector<HTMLElement>(".body")!;
    expect(bodyIframe(panelHost())).toBeNull();
    expect(collectText(body)).toContain("Anubis");

    panel.destroy();
  });

  it("re-opens after ✕ when the user explicitly picks a player", async () => {
    const panel = mountRoomReplayPanel();
    const roster = [{ player_id: "a", nickname: "A", faction: "faction1" as const }];
    const wrap = panelHost().shadowRoot!.querySelector<HTMLElement>(".wrap")!;

    panel.setRoster(roster);
    panelHost().shadowRoot!.querySelector<HTMLButtonElement>(".close")!.click();
    expect(wrap.classList.contains("hidden")).toBe(true);

    panel.showPlayer("A", { playerId: "a" }); // explicit user action wins
    expect(wrap.classList.contains("hidden")).toBe(false);

    // …and a later roster refresh keeps it open (the close is forgotten).
    panel.setRoster(roster);
    expect(wrap.classList.contains("hidden")).toBe(false);

    panel.destroy();
  });

  it("ignores a message from a foreign/stale window (does not reveal the frame)", async () => {
    const panel = mountRoomReplayPanel();
    panel.showPlayer("Nomad");
    const frame = await waitForIframe();

    expect(frame.classList.contains("loading")).toBe(true);
    // A different window (a stale previous-render frame, or a third-party widget
    // spoofing our message shape) must NOT reveal a frame that hasn't painted.
    dispatchForeignMessage("ready");
    expect(frame.classList.contains("loading")).toBe(true);

    // The frame's own viewer still reveals it normally.
    dispatchViewerMessage(frame, "ready");
    expect(frame.classList.contains("loading")).toBe(false);

    panel.destroy();
  });
});
