// Tactical-map panel for the FACEIT match room.
//
// A self-contained "black window" hosting the backend's replay viewer (CT and T
// movement plus utility over a player's last N matches), together with an
// in-panel roster strip so any player in the room can be inspected with one
// click.
//
// Placement rules (see `positionInColumn`):
//   * live in the room's middle "info" column;
//   * sit DIRECTLY BELOW FACEIT's own matchmaking call-to-action and ABOVE any
//     third-party widget injected into the same column;
//   * the position is re-asserted on every mutation, so widgets that mount
//     later are pushed below rather than above.
// Falls back to a fixed bottom-right dock when the column cannot be located.

import { resolveBackendUrl } from "../../render/replay-launcher";
import { BETA_MAPS, faceitMapToDisplay } from "../../shared/constants";
import { escapeHtml as esc, safeAvatarUrl } from "../../shared/sanitize";
import { sendMessage } from "../../shared/messaging";
import { REPLAY_PANEL_ATTR as PANEL_ATTR } from "../shared/injected-attrs";
import {
  PREFIRE_BRAND_CSS,
  prefireBetaBadgeHtml,
  prefireMarkSvg,
  prefireWordmarkHtml,
} from "../shared/brand";
import { scrapeRoomRoster } from "./roster-scrape";
import { track } from "../shared/track";
import { VIEWER_MSG_SOURCE, LEGACY_VIEWER_MSG_SOURCE } from "../shared/replay-embed";
import { getLanguage, t } from "../../shared/i18n";

// The viewer postMessage contract (ready/error handshake) lives in
// ../shared/replay-embed.ts, shared with the profile overlay's embedded map.
// Re-exported from here for the existing consumers/tests of this module.
export { VIEWER_MSG_SOURCE, LEGACY_VIEWER_MSG_SOURCE };

// Cache-buster computed once per page load so the iframe always picks up the
// current viewer (the backend serves it as a static file; without this the
// browser kept serving a stale cached copy). Stable within a session, so
// switching players reuses the cached viewer.
const VIEWER_CACHE_BUST = Date.now().toString(36);

// Panel state icons (lucide `map` and `triangle-alert`). These used to be
// emoji, which render differently across operating systems and looked out of
// place next to the extension's other SVG icons.
const MAP_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"' +
  ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/>' +
  '<path d="M15 5.764v15"/><path d="M9 3.236v15"/></svg>';
const ALERT_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"' +
  ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/>' +
  '<path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
const ROW_SELECTOR =
  '[class*="ListContentPlayer__Holder"], [class*="ListContentPlayer__Background"], [class*="StyledListContentPlayer"]';

/** A player as shown in the in-panel roster strip. */
export interface RosterPlayer {
  player_id: string;
  nickname: string;
  faction: "faction1" | "faction2";
  level?: number | null;
  avatar?: string | null;
}

export interface ShowPlayerOpts {
  /** FACEIT player GUID. Preferred over the nickname for the viewer URL: the
   * backend's stored nickname goes stale when the player renames on FACEIT,
   * the GUID never does. */
  playerId?: string | null;
  /** Map name (default "mirage"). */
  map?: string;
}

export interface RoomReplayPanel {
  /** Provide / refresh the room roster shown as clickable chips. */
  setRoster(players: RosterPlayer[]): void;
  /** Show the tactical map for a player (defaults map to "mirage"). */
  showPlayer(nickname: string, opts?: ShowPlayerOpts): void;
  /**
   * Tell the panel which map the room picked (a FACEIT id such as "de_dust2";
   * null means not known or not picked yet). For a map outside the beta pool
   * the panel keeps showing, with a clear "this map is not supported yet"
   * notice instead of the viewer, so the silence is not read as a bug.
   */
  setRoomMap(mapId: string | null): void;
  destroy(): void;
}

function lca(a: HTMLElement, b: HTMLElement): HTMLElement | null {
  const anc = new Set<HTMLElement>();
  let cur: HTMLElement | null = a;
  while (cur) {
    anc.add(cur);
    cur = cur.parentElement;
  }
  cur = b;
  while (cur) {
    if (anc.has(cur)) return cur;
    cur = cur.parentElement;
  }
  return null;
}

/**
 * Locate the room's middle info column: the child of the grid that holds both
 * team lists which itself contains NO player row and sits horizontally between
 * the two team columns. Returns null when the layout can't be read confidently.
 */
export function findMiddleColumn(): HTMLElement | null {
  const rows = Array.from(document.querySelectorAll<HTMLElement>(ROW_SELECTOR));
  const withX = rows
    .map((r) => {
      const rect = r.getBoundingClientRect();
      return { r, cx: rect.left + rect.width / 2, w: rect.width };
    })
    .filter((o) => o.w > 0);
  if (withX.length < 2) return null;

  let leftRow = withX[0];
  let rightRow = withX[0];
  for (const o of withX) {
    if (o.cx < leftRow.cx) leftRow = o;
    if (o.cx > rightRow.cx) rightRow = o;
  }
  if (rightRow.cx - leftRow.cx < 120) return null; // single-column / stacked layout

  const grid = lca(leftRow.r, rightRow.r);
  if (!grid) return null;

  const midX = (leftRow.cx + rightRow.cx) / 2;
  let best: { el: HTMLElement; score: number } | null = null;
  for (const child of Array.from(grid.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.querySelector(ROW_SELECTOR)) continue; // a team column
    const rect = child.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 60) continue;
    const cx = rect.left + rect.width / 2;
    const score = -Math.abs(cx - midX); // prefer the child closest to the centre
    if (!best || score > best.score) best = { el: child, score };
  }
  return best?.el ?? null;
}

// FACEIT's "back to matchmaking / play again" CTA. Matched by visible text so it
// survives class-name churn and works across the RU/EN locales we target.
const MATCHMAKING_TEXT = /подбор|matchmaking|играть снова|play again|сыграть/i;

/**
 * Within the middle column, find the DIRECT child that contains FACEIT's
 * matchmaking CTA. The panel is inserted right after this child so it lands just
 * below the orange button and above any third-party widget. Returns null when
 * the button can't be found (caller then inserts at the top of the column).
 */
function matchmakingColumnChild(col: HTMLElement): HTMLElement | null {
  const clickable = Array.from(
    col.querySelectorAll<HTMLElement>('a, button, [role="button"]'),
  );
  let btn: HTMLElement | null = null;
  for (const el of clickable) {
    // own text only (avoid matching a big wrapper that contains the label deep
    // inside); the CTA's label lives directly on the button.
    const text = (el.textContent ?? "").trim();
    if (!text || text.length > 40) continue;
    if (MATCHMAKING_TEXT.test(text)) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 14) {
        btn = el;
        break;
      }
    }
  }
  if (!btn) return null;
  // Climb to the direct child of the column.
  let child: HTMLElement = btn;
  while (child.parentElement && child.parentElement !== col) {
    child = child.parentElement;
  }
  return child.parentElement === col ? child : null;
}

const PANEL_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.wrap {
  /* Prefire brand palette (mirrors options.css): neutral graphite surfaces +
     Prefire orange accent, no blue tint. */
  --accent:#ff5500; --accent-2:#ff6a1f;
  --bg:#1c1c1c; --bg-2:#131313; --surface:#252525;
  --line:rgba(255,255,255,.06); --line-2:rgba(255,255,255,.12);
  --ink:#ffffff; --muted:#9a9a9a; --muted-2:#6a6a6a;
  display:flex; flex-direction:column; width:100%;
  margin:12px 0; border:1px solid var(--line-2); border-radius:12px; overflow:hidden;
  background:linear-gradient(180deg,#1c1c1c,#131313);
  box-shadow:0 12px 30px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.03);
  font-family:'Play',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; color:var(--ink);
  position:relative; z-index:2147483000;
}
.wrap.dock {
  position:fixed; right:16px; bottom:16px; width:392px; max-height:88vh; margin:0;
}
.wrap.hidden { display:none; }

/* ---- header ---- */
.bar { display:flex; align-items:center; gap:9px; padding:10px 13px;
  border-bottom:1px solid var(--line); background:rgba(255,255,255,.02); }
.bar .brand { display:flex; align-items:center; gap:7px; flex:0 0 auto; }
.bar .brand svg { display:block; }
.bar .ttl { font-size:10.5px; font-weight:800; letter-spacing:.1em; text-transform:uppercase;
  color:var(--muted); white-space:nowrap; border-left:1px solid var(--line-2);
  padding-left:10px; }
.bar .who { font-size:13px; font-weight:800; letter-spacing:.01em; color:var(--ink);
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.bar .who:empty { display:none; }
.bar .sp { flex:1; }
.bar button { all:unset; cursor:pointer; color:var(--muted); font-size:14px; line-height:1;
  width:26px; height:26px; display:flex; align-items:center; justify-content:center;
  border-radius:6px; transition:background-color .12s, color .12s; }
.bar button:hover { color:var(--ink); background:rgba(255,255,255,.08); }

/* ---- roster strip ---- */
.roster { display:flex; gap:8px; padding:9px 10px; border-bottom:1px solid var(--line);
  background:rgba(0,0,0,.18); }
.team { display:flex; flex-direction:column; gap:4px; flex:1; min-width:0; }
.team .lbl { font-size:8.5px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted-2);
  padding:0 4px 2px; font-weight:800; }
.pchip { all:unset; cursor:pointer; display:flex; align-items:center; gap:7px;
  padding:5px 7px; border-radius:7px; border:1px solid transparent; min-width:0;
  transition:background-color .12s, border-color .12s; }
.pchip:hover { background:rgba(255,255,255,.05); }
.pchip:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.pchip.active { background:rgba(255,85,0,.14); border-color:rgba(255,85,0,.5); }
.pchip .av { width:20px; height:20px; border-radius:5px; flex:0 0 auto;
  background:#252525 center/cover no-repeat; display:flex; align-items:center; justify-content:center;
  font-size:10px; font-weight:800; color:var(--muted); border:1px solid var(--line-2); overflow:hidden; }
.pchip .av img { width:100%; height:100%; object-fit:cover; display:block; }
.pchip .nk { font-size:12px; font-weight:600; white-space:nowrap; overflow:hidden;
  text-overflow:ellipsis; flex:1; min-width:0; color:#d6d6d6; }
.pchip:hover .nk { color:var(--ink); }
.pchip.active .nk { color:#ffffff; }
.pchip.active .av { border-color:rgba(255,85,0,.6); color:var(--accent-2); }
.pchip .lv { font-size:9.5px; font-weight:800; color:var(--muted-2); flex:0 0 auto; }

/* ---- viewer body ---- */
.body { position:relative; width:100%; aspect-ratio:1/1.3; background:#121212; }
.body iframe { position:absolute; inset:0; width:100%; height:100%; border:0; display:block; }
/* Hidden until the viewer postMessages that it has painted, so the browser's
   own connection-refused page never flashes through. */
.body iframe.loading { opacity:0; pointer-events:none; }
.state { position:absolute; inset:0; display:flex; flex-direction:column; gap:11px;
  align-items:center; justify-content:center; padding:22px; text-align:center;
  color:var(--muted); font-size:12px; line-height:1.55; background:#121212; }
.state b { color:var(--accent-2); }
.state .ico { line-height:0; opacity:.9; }
.state .ico svg { width:26px; height:26px; display:block; }
.state.gone { display:none; }
.spin { width:26px; height:26px; border-radius:50%; border:3px solid rgba(255,255,255,.12);
  border-top-color:var(--accent); animation:sp 0.8s linear infinite; }
@keyframes sp { to { transform:rotate(360deg); } }
.state .retry { all:unset; cursor:pointer; margin-top:4px; padding:6px 14px; border-radius:7px;
  background:var(--accent); color:#160a02; font-weight:800; font-size:11.5px; }
.state .retry:hover { background:var(--accent-2); }
${PREFIRE_BRAND_CSS}
.bar .pf-word { font-size:12.5px; }
`;

export function mountRoomReplayPanel(): RoomReplayPanel {
  let destroyed = false;
  let backendBase: string | null = null;
  let currentNick: string | null = null;
  let currentPlayerId: string | null = null;
  let currentMap = "mirage";
  let roomMapId: string | null = null;
  let roster: RosterPlayer[] = [];
  let rafHandle: number | null = null;
  let loadTimer: number | null = null;
  let msgHandler: ((e: MessageEvent) => void) | null = null;
  let renderToken = 0;
  let trackedShown = false;
  // The user hit ✕: roster refreshes (onPlayers fires again on the phase-2
  // enriched batch) must not force the panel back open. An explicit showPlayer
  // resets it. The flag dies with the panel, so a room change starts fresh.
  let userClosed = false;

  const host = document.createElement("div");
  host.setAttribute(PANEL_ATTR, "1");
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  shadow.appendChild(style);

  const wrap = document.createElement("div");
  wrap.className = "wrap hidden";
  wrap.innerHTML = `
    <div class="bar">
      <span class="brand">${prefireMarkSvg("room-panel", 18)}${prefireWordmarkHtml()}${prefireBetaBadgeHtml()}</span>
      <span class="ttl">${esc(t("replay.tacticalMap"))}</span>
      <span class="who"></span>
      <span class="sp"></span>
      <button class="close" title="${esc(t("replay.hide"))}" type="button">✕</button>
    </div>
    <div class="roster"></div>
    <div class="body">
      <div class="state">
        <div>${t("panel.pickPlayerPrompt")}</div>
      </div>
    </div>
  `;
  shadow.appendChild(wrap);

  const whoEl = wrap.querySelector<HTMLElement>(".who")!;
  const rosterEl = wrap.querySelector<HTMLElement>(".roster")!;
  const bodyEl = wrap.querySelector<HTMLElement>(".body")!;

  wrap.querySelector<HTMLButtonElement>(".close")!.addEventListener("click", () => {
    userClosed = true;
    wrap.classList.add("hidden");
  });

  /**
   * Display name of the room's picked map when it is OUTSIDE the beta pool
   * (null = map unknown or supported). "de_dust2" → "Dust2".
   */
  function unsupportedMapDisplay(): string | null {
    if (!roomMapId) return null;
    const display = faceitMapToDisplay(roomMapId);
    return BETA_MAPS.has(display.toLowerCase()) ? null : display;
  }

  // `playerKey` goes into the viewer's `player=` param: the FACEIT GUID when
  // known (survives nickname changes; the backend resolves both), else the
  // visible nickname.
  function viewerUrl(base: string, playerKey: string, map: string, embed: boolean): string {
    // Last 5 matches (side-aggregate over the player's recent games).
    const q = new URLSearchParams({ player: playerKey, map, n: "5" });
    if (embed) q.set("embed", "1");
    q.set("v", VIEWER_CACHE_BUST); // force a fresh viewer, never a stale cached one
    q.set("lang", getLanguage()); // keep the embedded map in the extension's language
    return `${base.replace(/\/+$/, "")}/replay?${q.toString()}`;
  }

  function avatarHtml(p: RosterPlayer): string {
    const url = safeAvatarUrl(p.avatar);
    if (url) return `<span class="av"><img src="${esc(url)}" alt="" loading="lazy"></span>`;
    return `<span class="av">${avatarInitial(p.nickname)}</span>`;
  }

  function avatarInitial(nickname: string): string {
    return esc((nickname.trim()[0] ?? "?").toUpperCase());
  }

  /**
   * The FACEIT match API snapshots avatar URLs at match time; players who
   * re-uploaded theirs since get dead CDN links (HTTP 400) that render as a
   * blank dark square. Swap a failed image for the initial-letter fallback and
   * queue the player for a live-DOM heal (the room page always carries the
   * fresh avatar once FACEIT renders the roster, often AFTER our data lands).
   */
  const avatarHealQueue = new Map<string, HTMLElement>();

  function fallbackOnAvatarError(chip: HTMLElement, nickname: string): void {
    const img = chip.querySelector<HTMLImageElement>(".av img");
    if (!img) return;
    img.addEventListener("error", () => {
      const av = chip.querySelector<HTMLElement>(".av");
      if (av) av.innerHTML = avatarInitial(nickname);
      avatarHealQueue.set(nickname, chip);
    });
  }

  /** Retry queued avatars against the live roster DOM (runs off the panel's
   *  existing MutationObserver, so it fires exactly when FACEIT renders rows). */
  function healBrokenAvatars(): void {
    if (avatarHealQueue.size === 0) return;
    const scraped = scrapeRoomRoster([...avatarHealQueue.keys()]);
    for (const [nickname, chip] of [...avatarHealQueue]) {
      const url = safeAvatarUrl(scraped.get(nickname.trim().toLowerCase())?.avatar);
      if (!url) continue; // row not rendered yet, retry on a later mutation
      avatarHealQueue.delete(nickname);
      const av = chip.querySelector<HTMLElement>(".av");
      if (!av) continue;
      av.innerHTML = `<img src="${esc(url)}" alt="" loading="lazy">`;
      // If even the live URL fails, settle on the initial (no re-queue).
      av.querySelector("img")?.addEventListener("error", () => {
        av.innerHTML = avatarInitial(nickname);
      });
    }
  }

  function renderRoster(): void {
    avatarHealQueue.clear(); // chips are about to be rebuilt, drop stale refs
    if (roster.length === 0) {
      rosterEl.style.display = "none";
      return;
    }
    rosterEl.style.display = "flex";
    const groups: Array<["faction1" | "faction2", string]> = [
      ["faction1", t("team.team1")],
      ["faction2", t("team.team2")],
    ];
    rosterEl.innerHTML = "";
    for (const [faction, label] of groups) {
      const members = roster.filter((p) => p.faction === faction);
      if (members.length === 0) continue;
      const team = document.createElement("div");
      team.className = "team";
      team.innerHTML = `<div class="lbl">${label}</div>`;
      for (const p of members) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "pchip";
        chip.dataset.nick = p.nickname.toLowerCase();
        if (currentNick && p.nickname.toLowerCase() === currentNick.toLowerCase()) {
          chip.classList.add("active");
        }
        chip.title = t("panel.chipTitle", { name: p.nickname });
        chip.innerHTML = `${avatarHtml(p)}<span class="nk">${esc(p.nickname)}</span>${
          p.level != null ? `<span class="lv">${esc(String(p.level))}</span>` : ""
        }`;
        fallbackOnAvatarError(chip, p.nickname);
        chip.addEventListener("click", () => showPlayer(p.nickname, { playerId: p.player_id }));
        team.appendChild(chip);
      }
      rosterEl.appendChild(team);
    }
  }

  function syncActiveChip(): void {
    const want = currentNick?.toLowerCase() ?? "";
    rosterEl.querySelectorAll<HTMLElement>(".pchip").forEach((c) => {
      c.classList.toggle("active", c.dataset.nick === want);
    });
  }

  function setState(html: string | null, opts?: { spinner?: boolean }): void {
    const existing = bodyEl.querySelector<HTMLElement>(".state");
    if (existing) existing.remove();
    if (html === null) return;
    const state = document.createElement("div");
    state.className = "state";
    state.innerHTML = `${opts?.spinner ? '<div class="spin"></div>' : ""}<div>${html}</div>`;
    bodyEl.appendChild(state);
  }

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

  /**
   * The room picked a map the beta doesn't cover: keep the panel visible, but
   * replace the viewer with an honest notice, silence here reads as "the
   * extension is broken".
   */
  function showUnsupportedNotice(mapDisplay: string): void {
    clearLoadWait();
    renderToken++; // invalidate any in-flight iframe render
    whoEl.textContent = "";
    bodyEl.querySelector("iframe")?.remove();
    setState(
      `<div class="ico">${MAP_ICON_SVG}</div>
       <div>${t("panel.unsupportedNotice", { map: esc(mapDisplay) })}</div>`,
    );
  }

  /** Friendly fallback when the viewer can't load at all (backend unreachable). */
  function showServiceError(): void {
    clearLoadWait();
    bodyEl.querySelector("iframe")?.remove();
    bodyEl.querySelector(".state")?.remove();
    const state = document.createElement("div");
    state.className = "state";
    state.innerHTML = `
      <div class="ico">${ALERT_ICON_SVG}</div>
      <div><b>${t("replay.serviceUnavailableTitle")}</b><br>${t("replay.serviceUnavailableBody")}</div>`;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "retry";
    retry.textContent = t("common.retry");
    retry.addEventListener("click", () => renderIframe());
    state.appendChild(retry);
    bodyEl.appendChild(state);
  }

  function renderIframe(): void {
    if (!currentNick || !backendBase) return;
    if (unsupportedMapDisplay()) return; // the notice owns the body on non-beta maps
    const myToken = ++renderToken;
    whoEl.textContent = currentNick;
    clearLoadWait();
    bodyEl.querySelector("iframe")?.remove();
    setState(`${t("replay.loadingTitle")}<br>${t("replay.loadingBody")}`, {
      spinner: true,
    });

    // Fast path: probe the backend via the SW (bypasses CORS). If it's
    // unreachable, show a clean message right away instead of waiting out the
    // timeout / flashing the browser's broken-frame page.
    void sendMessage<boolean>({ kind: "ping_backend" })
      .then((res) => {
        if (destroyed || myToken !== renderToken) return;
        if (!(res.ok && res.data === true)) showServiceError();
      })
      .catch(() => {
        /* SW unavailable, the message/timeout path still covers failures */
      });

    // The iframe starts hidden (.loading). The browser paints its OWN error page
    // inside an iframe while it loads, so we only reveal once the viewer itself
    // postMessages that it has rendered (ready) or shown its own clean error.
    const frame = document.createElement("iframe");
    frame.className = "loading";
    frame.src = viewerUrl(backendBase, currentPlayerId ?? currentNick, currentMap, true);
    frame.setAttribute("allow", "fullscreen");

    const reveal = (): void => {
      // Invalidate the token: a late negative backend ping, arriving up to the
      // service worker's timeout later, must not tear down a viewer that has
      // already rendered.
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
    }, 30000);
    frame.addEventListener("error", () => {
      if (myToken === renderToken) showServiceError();
    });

    bodyEl.appendChild(frame);
  }

  function showPlayer(nickname: string, opts?: ShowPlayerOpts): void {
    if (destroyed) return;
    currentNick = nickname;
    currentPlayerId = opts?.playerId?.trim() || null;
    currentMap = opts?.map ?? "mirage";
    userClosed = false; // explicit user action re-opens the panel
    wrap.classList.remove("hidden");
    if (!trackedShown) {
      trackedShown = true;
      track("replay_panel_opened");
    }
    syncActiveChip();
    ensureMounted();
    const unsupported = unsupportedMapDisplay();
    if (unsupported) {
      showUnsupportedNotice(unsupported);
    } else if (backendBase) {
      renderIframe();
    }
    host.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }

  // --- placement / re-anchoring ------------------------------------------- //
  // FACEIT's own elements are styled-components: their classes carry an
  // `sc-<hash>` token and/or a `CamelCase__Part` token. Third-party extension
  // hosts (and ours) don't, which lets us tell "native" from "injected".
  function looksFaceitNative(el: Element): boolean {
    const cls = typeof el.className === "string" ? el.className : "";
    return /\bsc-[a-z0-9]/i.test(cls) || /[A-Za-z]{2,}__[A-Za-z]/.test(cls);
  }
  function isForeignInjected(el: Element): boolean {
    if (el === host) return false;
    if (el instanceof HTMLElement && el.hasAttribute(PANEL_ATTR)) return false;
    return !looksFaceitNative(el);
  }

  // Node our panel should sit immediately BEFORE (null = append at the end).
  function desiredRef(col: HTMLElement): Node | null {
    // Best case: directly after FACEIT's own matchmaking call-to-action.
    const anchor = matchmakingColumnChild(col);
    if (anchor && anchor.parentElement === col) return anchor.nextSibling;
    // Otherwise: just before the first third-party widget, so we stay above all
    // other extensions while remaining below FACEIT's native content.
    for (const ch of Array.from(col.children)) {
      if (isForeignInjected(ch)) return ch;
    }
    // Nothing foreign yet → append at the END (below native content). We never
    // insert at the very top, so the panel can't end up above the whole room.
    return null;
  }

  function positionInColumn(col: HTMLElement): void {
    wrap.classList.remove("dock");
    const ref = desiredRef(col);
    if (ref === host) return; // already right after the anchor
    // Already in the right slot? (ref===null means we must be the last child.)
    if (host.parentElement === col && host.nextSibling === ref) return;
    col.insertBefore(host, ref);
  }

  function ensureMounted(): void {
    if (destroyed) return;
    // Once we're settled inside the live page, STOP re-positioning. Re-asserting
    // our slot on every DOM mutation starts a tug-of-war with other extensions
    // (e.g. the skin-ad widget) that also re-assert their slot, both then
    // flicker endlessly. We place the panel once and let the layout settle: if a
    // pushier widget grabs the top slot, we simply end up just below it (which is
    // fine). We only (re)place when FACEIT detached us or we're still docked.
    if (host.isConnected && !wrap.classList.contains("dock")) return;
    const col = findMiddleColumn();
    if (col) {
      positionInColumn(col);
    } else if (!host.isConnected) {
      wrap.classList.add("dock");
      document.body.appendChild(host);
    }
  }

  const schedule = (): void => {
    if (destroyed || rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      ensureMounted();
      healBrokenAvatars();
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });

  void resolveBackendUrl().then((url) => {
    if (destroyed) return;
    backendBase = url;
    if (currentNick && !unsupportedMapDisplay()) renderIframe();
  });
  ensureMounted();

  return {
    setRoomMap(mapId): void {
      if (destroyed) return;
      roomMapId = mapId;
      const unsupported = unsupportedMapDisplay();
      if (unsupported) showUnsupportedNotice(unsupported);
    },
    setRoster(players): void {
      if (destroyed) return;
      roster = players.slice();
      renderRoster();
      // Do not reopen the panel over the user's explicit close: onPlayers
      // arrives twice, once with the fast roster and once with the enriched
      // batch.
      if (players.length > 0 && !userClosed) wrap.classList.remove("hidden");
      ensureMounted();
      // We intentionally DON'T auto-fetch a bundle on mount: the first request
      // for an un-cached player makes the backend parse several demos, and doing
      // that on every page load would spike CPU while the room is still
      // hydrating. The roster + prompt show immediately; clicking a chip loads
      // the map (a player whose bundle is already cached is instant).
    },
    showPlayer,
    destroy(): void {
      destroyed = true;
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      clearLoadWait();
      observer.disconnect();
      host.remove();
    },
  };
}
