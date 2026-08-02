// The embedded tactical map: a card holding an iframe of the backend's replay
// viewer, animating a player's movement and grenades over their last N matches.
// The same handshake as the lobby panel (room-replay-panel.ts): the iframe stays
// hidden until the viewer reports through postMessage that it has painted,
// otherwise the browser's own error page flashes through it.

import { buildReplayUrl } from "../../render/replay-launcher";
import { sendMessage } from "../../shared/messaging";
import { getLanguage, t } from "../../shared/i18n";

// The replay viewer the backend serves posts `{ source, status }` into its
// embedder to report that it has painted ("ready") or reached its own error
// state ("error"). Both the canonical source name and an older one are
// accepted, so the viewer can be renamed without breaking existing embeds.
export const VIEWER_MSG_SOURCE = "prefire-replay";
export const LEGACY_VIEWER_MSG_SOURCE = "cshelp-replay";

// Cache-buster computed once per page load so the iframe always picks up the
// current viewer (the backend serves it as a static file; without this the
// browser kept serving a stale cached copy). Stable within a session, so
// switching players/maps reuses the cached viewer.
const VIEWER_CACHE_BUST = Date.now().toString(36);

/** The first request for a new player parses demos, so the viewer gets up to
 *  half a minute. */
const LOAD_TIMEOUT_MS = 30000;

/**
 * localStorage key for the card's collapsed state. Survives map and page
 * changes, like the panel's dock side.
 */
export const REPLAY_FOLD_STORAGE_KEY = "prefire.replayFold";

function readFoldCollapsed(): boolean {
  try {
    return localStorage.getItem(REPLAY_FOLD_STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function writeFoldCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(REPLAY_FOLD_STORAGE_KEY, collapsed ? "collapsed" : "open");
  } catch {
    /* private mode or quota exceeded: carry on without remembering the state */
  }
}

export interface ReplayEmbedOpts {
  /** Backend base URL (see resolveBackendUrl in render/replay-launcher.ts). */
  backendBase: string;
  /** The visible nickname, used as a fallback when the player id is unknown. */
  player: string;
  /** The FACEIT player id, preferred because it survives a nickname change. */
  playerId?: string;
  /** Map name, e.g. "mirage". */
  map: string;
  /** How many recent matches to animate (default 5). */
  n?: number;
}

export interface ReplayEmbed {
  /** Card root, caller inserts it wherever the map should live. */
  el: HTMLElement;
  /** Remove the card and stop all timers/listeners. Idempotent. */
  destroy(): void;
}

/**
 * Mount the tactical-map card with a live viewer inside. Styles are the
 * `.replay-*` rules in overlay.css; the card is designed for the overlay shell's
 * body.
 */
export function createReplayEmbed(opts: ReplayEmbedOpts): ReplayEmbed {
  const n = Math.max(1, Math.floor(opts.n ?? 5));
  let destroyed = false;
  let renderToken = 0;
  let loadTimer: number | null = null;
  let msgHandler: ((e: MessageEvent) => void) | null = null;

  const el = document.createElement("div");
  el.className = "replay-card";

  // The header holds only the title and the collapse chevron: no outbound
  // links, the map lives inside the panel.
  const head = document.createElement("div");
  head.className = "replay-head";
  const title = document.createElement("h4");
  title.textContent = `${t("replay.tacticalMap")} · ${t("replay.matchesCount", { n })}`;
  head.appendChild(title);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "replay-toggle";
  // A chevron pointing up means "collapse"; CSS rotates it down when collapsed.
  toggle.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>';
  head.appendChild(toggle);

  const body = document.createElement("div");
  body.className = "replay-body";
  // Accordion wrapper: the height animates through max-height rather than by
  // measuring a pixel height (see .replay-fold in overlay.css).
  const fold = document.createElement("div");
  fold.className = "replay-fold";
  fold.appendChild(body);
  el.append(head, fold);

  function clearLoadWait(): void {
    if (loadTimer !== null) {
      window.clearTimeout(loadTimer);
      loadTimer = null;
    }
    if (msgHandler) {
      window.removeEventListener("message", msgHandler);
      msgHandler = null;
    }
  }

  function setState(html: string | null, o?: { spinner?: boolean }): void {
    body.querySelector(".replay-state")?.remove();
    if (html === null) return;
    const state = document.createElement("div");
    state.className = "replay-state";
    state.innerHTML = `${o?.spinner ? '<div class="replay-spin"></div>' : ""}<div>${html}</div>`;
    body.appendChild(state);
  }

  /** Friendly fallback when the viewer can't load at all (backend unreachable). */
  function showServiceError(): void {
    clearLoadWait();
    body.querySelector("iframe")?.remove();
    setState(
      `<b>${t("replay.serviceUnavailableTitle")}</b><br>${t("replay.serviceUnavailableBody")}`,
    );
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn replay-retry";
    retry.textContent = t("common.retry");
    retry.addEventListener("click", () => render());
    body.querySelector(".replay-state")?.appendChild(retry);
  }

  // Lazy first render: a card restored in the collapsed state does not load the
  // viewer at all, since the first request for a new player parses demos on the
  // backend. The iframe appears on the first expand. Collapsing a live one does
  // NOT unload it.
  let rendered = false;

  function applyFold(collapsed: boolean): void {
    el.classList.toggle("collapsed", collapsed);
    toggle.setAttribute("aria-expanded", String(!collapsed));
    const label = collapsed ? t("replay.expandAria") : t("replay.collapseAria");
    toggle.title = collapsed ? t("replay.expand") : t("replay.collapse");
    toggle.setAttribute("aria-label", label);
    if (!collapsed && !rendered) render();
  }

  // One handler for the whole header, so clicks on the title and on the chevron
  // (whose click bubbles up here) behave identically.
  head.addEventListener("click", () => {
    const collapsed = !el.classList.contains("collapsed");
    writeFoldCollapsed(collapsed);
    applyFold(collapsed);
  });

  function render(): void {
    if (destroyed) return;
    rendered = true;
    const src = buildReplayUrl({
      backendBase: opts.backendBase,
      player: opts.player,
      playerId: opts.playerId,
      map: opts.map,
      n,
      embed: true,
      cacheBust: VIEWER_CACHE_BUST,
      lang: getLanguage(),
    });
    if (!src) return; // nothing to start without a player and a map; the caller has both

    const myToken = ++renderToken;
    clearLoadWait();
    body.querySelector("iframe")?.remove();
    setState(
      `${t("replay.loadingTitle")}<br>${t("replay.loadingBody")}`,
      { spinner: true },
    );

    // Fast path: probe the backend via the SW (bypasses CORS). If it's
    // unreachable, show a clean message right away instead of waiting out the
    // timeout / flashing the browser's broken-frame page.
    void sendMessage<boolean>({ kind: "ping_backend" })
      .then((res) => {
        // The token guard rejects both a concurrent new render and one that has
        // already revealed, since revealing increments the token.
        if (destroyed || myToken !== renderToken) return;
        if (!(res.ok && res.data === true)) showServiceError();
      })
      .catch(() => {
        /* SW unavailable, the message/timeout path still covers failures */
      });

    // The iframe starts hidden (.loading). The browser paints its OWN error
    // page inside an iframe while it loads, so we only reveal once the viewer
    // itself postMessages that it rendered (ready) or showed its own clean
    // error.
    const frame = document.createElement("iframe");
    frame.className = "loading";
    frame.src = src;
    frame.setAttribute("allow", "fullscreen");

    const reveal = (): void => {
      // Invalidate the token: a late negative backend ping must not tear down a
      // viewer that has already rendered.
      renderToken++;
      clearLoadWait();
      frame.classList.remove("loading");
      setState(null);
    };
    msgHandler = (e: MessageEvent) => {
      // Trust only messages from THIS frame's own viewer window, ignore stale
      // previous-render frames and foreign widgets spoofing our shape.
      if (e.source !== frame.contentWindow) return;
      const d = e.data as { source?: string; status?: string } | null;
      if (!d || (d.source !== VIEWER_MSG_SOURCE && d.source !== LEGACY_VIEWER_MSG_SOURCE)) return;
      if (d.status === "ready" || d.status === "error") reveal();
    };
    window.addEventListener("message", msgHandler);
    loadTimer = window.setTimeout(() => {
      if (myToken === renderToken) showServiceError();
    }, LOAD_TIMEOUT_MS);
    frame.addEventListener("error", () => {
      if (myToken === renderToken) showServiceError();
    });

    body.appendChild(frame);
  }

  applyFold(readFoldCollapsed()); // an expanded card renders the viewer straight away

  return {
    el,
    destroy(): void {
      destroyed = true;
      clearLoadWait();
      el.remove();
    },
  };
}
