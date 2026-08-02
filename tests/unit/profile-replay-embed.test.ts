import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createReplayEmbed,
  REPLAY_FOLD_STORAGE_KEY,
  VIEWER_MSG_SOURCE,
  LEGACY_VIEWER_MSG_SOURCE,
  type ReplayEmbed,
} from "../../src/content/shared/replay-embed";

// The embedded tactical map in the profile panel: instead of a link button, the
// backend's viewer itself is placed in the panel as an iframe, as in the lobby
// panel. This pins the handshake contract (the iframe stays hidden until the
// viewer reports through postMessage) and the lifecycle (destroy removes the
// window listener and the timers).

const GUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

// Minimal chrome stub: ping_backend resolves "reachable" by default so
// showServiceError doesn't tear the iframe down mid-test.
function setupChrome(sendMessage?: () => Promise<unknown>): void {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: { local: { get: async () => ({}) } },
    // `id` present = live context (an orphaned script has no runtime.id).
    runtime: {
      id: "test-extension",
      sendMessage: sendMessage ?? (async () => ({ ok: true, data: true })),
    },
  };
}

// happy-dom really tries to navigate an iframe the moment its src is set (it
// hits 127.0.0.1:8000, fails, and fires an error event that tears the iframe
// down mid-test). Neutralise the src setter for iframes so the element stays
// inert, we're testing the reveal/hide logic, not real navigation. Every
// assigned src is recorded in `capturedSrcs` so tests can assert the viewer
// URL the embed would have loaded.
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

// A message that genuinely came from this frame's own viewer window (the embed
// only trusts messages whose `source` is the frame's contentWindow). Defaults
// to the legacy source the backend viewer sends today.
function dispatchViewerMessage(
  frame: HTMLIFrameElement,
  status: "ready" | "error",
  source: string = LEGACY_VIEWER_MSG_SOURCE,
): void {
  const ev = new Event("message");
  (ev as unknown as { data: unknown }).data = { source, status };
  (ev as unknown as { source: unknown }).source = frame.contentWindow;
  window.dispatchEvent(ev);
}

// A message carrying our shape but from some OTHER window (a stale frame or a
// foreign widget). The embed must ignore it.
function dispatchForeignMessage(status: "ready" | "error"): void {
  const ev = new Event("message");
  (ev as unknown as { data: unknown }).data = {
    source: LEGACY_VIEWER_MSG_SOURCE,
    status,
  };
  (ev as unknown as { source: unknown }).source = {}; // not the frame's window
  window.dispatchEvent(ev);
}

function makeEmbed(): ReplayEmbed {
  const embed = createReplayEmbed({
    backendBase: "http://127.0.0.1:8000",
    player: "Nomad",
    playerId: GUID,
    map: "mirage",
  });
  document.body.appendChild(embed.el);
  return embed;
}

describe("profile replay embed — the tactical map inside the panel", () => {
  let embed: ReplayEmbed | null = null;

  beforeEach(() => {
    document.body.innerHTML = "";
    localStorage.clear();
    setupChrome();
    neutraliseIframeSrc();
  });
  afterEach(() => {
    embed?.destroy();
    embed = null;
    vi.restoreAllMocks();
    delete (globalThis as unknown as { chrome?: unknown }).chrome;
  });

  it("renders the card: heading with the match count, embed viewer URL, hidden iframe", () => {
    embed = makeEmbed();
    expect(embed.el.querySelector(".replay-head h4")!.textContent).toBe(
      "Тактическая карта · 5 матчей",
    );

    const frame = embed.el.querySelector("iframe");
    expect(frame).not.toBeNull();
    expect(frame!.classList.contains("loading")).toBe(true);

    expect(capturedSrcs).toHaveLength(1);
    const u = new URL(capturedSrcs[0]);
    expect(u.pathname).toBe("/replay");
    expect(u.searchParams.get("player")).toBe(GUID); // the player id, not the nickname
    expect(u.searchParams.get("map")).toBe("mirage");
    expect(u.searchParams.get("n")).toBe("5");
    expect(u.searchParams.get("embed")).toBe("1");
    expect(u.searchParams.get("v")).not.toBeNull(); // cache-buster
  });

  // The map lives only inside the panel: users must have no links out of it,
  // including any "open in a new tab".
  it("offers NO outbound links — the embedded viewer is the only surface", () => {
    embed = makeEmbed();
    expect(embed.el.querySelector("a")).toBeNull();
  });

  it("reveals the iframe only when the viewer signals it rendered", () => {
    embed = makeEmbed();
    const frame = embed.el.querySelector<HTMLIFrameElement>("iframe")!;
    expect(frame.classList.contains("loading")).toBe(true);
    expect(embed.el.querySelector(".replay-state")).not.toBeNull(); // the spinner

    dispatchViewerMessage(frame, "ready");
    expect(frame.classList.contains("loading")).toBe(false);
    expect(embed.el.querySelector(".replay-state")).toBeNull();
  });

  it("reveals on the viewer's own clean error state and accepts the canonical source", () => {
    embed = makeEmbed();
    const frame = embed.el.querySelector<HTMLIFrameElement>("iframe")!;
    dispatchViewerMessage(frame, "error", VIEWER_MSG_SOURCE);
    expect(frame.classList.contains("loading")).toBe(false);
  });

  it("ignores look-alike messages from foreign windows", () => {
    embed = makeEmbed();
    const frame = embed.el.querySelector<HTMLIFrameElement>("iframe")!;
    dispatchForeignMessage("ready");
    expect(frame.classList.contains("loading")).toBe(true); // stays hidden
  });

  it("shows the service-error state when the backend ping fails; retry re-renders", async () => {
    setupChrome(async () => ({ ok: true, data: false })); // backend unreachable
    embed = makeEmbed();
    await tick();

    expect(embed.el.querySelector("iframe")).toBeNull();
    const state = embed.el.querySelector(".replay-state");
    expect(state).not.toBeNull();
    expect(state!.textContent).toContain("Сервис недоступен");

    // Retry restarts the render, so a new iframe appears.
    setupChrome(); // the backend came back
    state!.querySelector<HTMLButtonElement>("button")!.click();
    expect(embed.el.querySelector("iframe")).not.toBeNull();
    expect(capturedSrcs.length).toBeGreaterThan(1);
  });

  // The "reveal then late ping" race: a viewer served from the browser cache
  // can report ready before the backend ping returns "unavailable". A late
  // negative ping must NOT tear down a live iframe.
  it("keeps a revealed viewer alive when a slow negative ping arrives late", async () => {
    let resolvePing!: (v: unknown) => void;
    setupChrome(() => new Promise((r) => (resolvePing = r)));
    embed = makeEmbed();
    const frame = embed.el.querySelector<HTMLIFrameElement>("iframe")!;

    dispatchViewerMessage(frame, "ready");
    expect(frame.classList.contains("loading")).toBe(false);

    resolvePing({ ok: true, data: false }); // "backend unreachable", but too late
    await tick();

    expect(embed.el.querySelector("iframe")).toBe(frame);
    expect(embed.el.textContent).not.toContain("Сервис недоступен");
  });

  // The card can be collapsed and expanded with the chevron in its header, and
  // the collapsed state survives a map or page change (localStorage). A live
  // iframe is NOT unloaded when collapsed, so expanding is instant.
  it("has a collapse toggle: click folds the card, flips aria and keeps the iframe", () => {
    embed = makeEmbed();
    const toggle = embed.el.querySelector<HTMLButtonElement>(".replay-toggle")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(embed.el.classList.contains("collapsed")).toBe(false);

    toggle.click();
    expect(embed.el.classList.contains("collapsed")).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(embed.el.querySelector("iframe")).not.toBeNull(); // not unloaded
    expect(localStorage.getItem(REPLAY_FOLD_STORAGE_KEY)).toBe("collapsed");

    toggle.click();
    expect(embed.el.classList.contains("collapsed")).toBe(false);
    expect(localStorage.getItem(REPLAY_FOLD_STORAGE_KEY)).toBe("open");
  });

  it("restores the collapsed state and defers the viewer load until first expand", () => {
    localStorage.setItem(REPLAY_FOLD_STORAGE_KEY, "collapsed");
    embed = makeEmbed();
    expect(embed.el.classList.contains("collapsed")).toBe(true);
    // Lazy render: a collapsed card does not call the backend at all, since the
    // first request for a new player parses demos.
    expect(embed.el.querySelector("iframe")).toBeNull();
    expect(capturedSrcs).toHaveLength(0);

    embed.el.querySelector<HTMLButtonElement>(".replay-toggle")!.click();
    expect(embed.el.classList.contains("collapsed")).toBe(false);
    expect(embed.el.querySelector("iframe")).not.toBeNull();
    expect(capturedSrcs).toHaveLength(1);
  });

  it("destroy removes the card and detaches the message listener", () => {
    embed = makeEmbed();
    const frame = embed.el.querySelector<HTMLIFrameElement>("iframe")!;
    embed.el.setAttribute("data-probe", "1");
    embed.destroy();
    expect(document.querySelector("[data-probe]")).toBeNull();
    // A message after destroy must not throw and must change nothing.
    dispatchViewerMessage(frame, "ready");
    expect(frame.classList.contains("loading")).toBe(true);
    embed = null;
  });
});
