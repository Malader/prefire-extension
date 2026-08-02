/**
 * Mounts the Prefire launcher button into FACEIT's native right-hand icon rail
 * (`AccountSidebarHolder`), directly above the FACEIT Forecast button when it is
 * present, so it sits in the same vertical strip as the neighbouring extensions
 * instead of floating over the page.
 *
 * FACEIT is a React SPA that re-renders the rail and wipes foreign nodes on
 * navigation, so a MutationObserver re-inserts the button whenever it disappears
 * or drifts away from its anchor. If the rail never appears (FACEIT redesign or a
 * page without it), we fall back to a fixed button pinned to the right edge so
 * settings stay reachable.
 */

import { ONLINE_POLL_INTERVAL_MS } from "../../shared/constants";
import { sendMessage } from "../../shared/messaging";
import { prefireMarkSvg } from "../shared/brand";
import { LAUNCHER_ID as BTN_ID, LAUNCHER_STYLE_ID as STYLE_ID } from "../shared/injected-attrs";

const FORECAST_BTN_ID = "fc-logo-button";
const RAIL_SELECTOR = '[class*="AccountSidebarHolder"]';
// How long to wait for FACEIT's native rail before showing the fixed fallback
// button. Pages with the rail (matchmaking, profile) usually render it within
// this window, so the button docks there without ever falling back; pages
// without a rail (match rooms) show the button quickly instead of stalling.
const FALLBACK_AFTER_MS = 1500;

/** Prefire brand mark (single source: src/content/shared/brand.ts), clip id
 * namespaced to avoid collisions when inlined into the host page DOM. */
const PREFIRE_MARK_SVG = prefireMarkSvg("rail", 30);

const BUTTON_CSS = `
#${BTN_ID} {
  width: 44px; height: 44px; margin: 0 10px 10px;
  box-sizing: border-box; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; position: relative; flex: 0 0 auto;
  background: #131313;
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
  transition: box-shadow .15s ease, transform .12s ease, border-color .15s ease;
  -webkit-tap-highlight-color: transparent;
}
#${BTN_ID}:hover {
  border-color: rgba(255, 90, 31, 0.55);
  box-shadow: 0 0 0 1px rgba(255, 90, 31, 0.5), 0 0 14px rgba(255, 90, 31, 0.22);
  transform: translateY(-1px);
}
#${BTN_ID}:active { transform: translateY(0); }
#${BTN_ID}:focus-visible { outline: 2px solid #ffa161; outline-offset: 2px; }
#${BTN_ID} svg { width: 30px; height: 30px; display: block; pointer-events: none; }
#${BTN_ID}.prefire-fallback {
  position: fixed; right: 12px; bottom: 84px; margin: 0;
  z-index: 2147483646;
}
.prefire-launcher-online {
  position: absolute; bottom: 2px; left: 50%; transform: translateX(-50%);
  font-size: 8px; font-weight: 700; letter-spacing: .03em; white-space: nowrap;
  color: #b8f5c8; background: rgba(14, 20, 14, .78); border-radius: 4px;
  padding: 1px 4px; pointer-events: none; line-height: 1.4;
}
`;

export interface RailLauncher {
  /** Update the button's tooltip/aria-label after a live language change,
   *  without remounting (so the settings drawer it toggles stays untouched). */
  relocalize(title: string): void;
  destroy(): void;
}

export interface RailLauncherConfig {
  /** Native tooltip text shown on hover. */
  title?: string;
  /** Invoked on a plain click. */
  onClick: () => void;
}

async function refreshLauncherOnline(badge: HTMLElement): Promise<void> {
  const res = await sendMessage<{ online: number; today: number } | null>({ kind: "get_online" });
  const data = res.ok ? res.data : null;
  if (data && data.online > 0) {
    badge.textContent = `${data.online} online`;
    badge.hidden = false;
  } else {
    badge.hidden = true;
  }
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = BUTTON_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

export function mountRailLauncher(config: RailLauncherConfig): RailLauncher {
  document.getElementById(BTN_ID)?.remove();
  ensureStyle();

  const btn = document.createElement("div");
  btn.id = BTN_ID;
  btn.setAttribute("role", "button");
  btn.tabIndex = 0;
  btn.title = config.title ?? "Prefire";
  btn.setAttribute("aria-label", config.title ?? "Prefire");
  btn.innerHTML = PREFIRE_MARK_SVG;

  const onlineBadge = document.createElement("span");
  onlineBadge.className = "prefire-launcher-online";
  onlineBadge.hidden = true;
  btn.appendChild(onlineBadge);
  void refreshLauncherOnline(onlineBadge);
  const onlinePollInterval = window.setInterval(
    () => void refreshLauncherOnline(onlineBadge),
    ONLINE_POLL_INTERVAL_MS,
  );

  const fire = (ev: Event): void => {
    ev.preventDefault();
    ev.stopPropagation();
    config.onClick();
  };
  btn.addEventListener("click", fire);
  btn.addEventListener("keydown", (ev: KeyboardEvent) => {
    if (ev.key === "Enter" || ev.key === " ") fire(ev);
  });

  let destroyed = false;
  let fallbackActive = false;

  /** The FACEIT icon stack lives in:
   *    AccountSidebarHolder > ClickawayOverride (display:contents)
   *      > SideBarContainer (flex column, justify-content: space-between)
   *        > TopContent  ← native icons (and Forecast) live here.
   *  Appending to the rail root or SideBarContainer instead drops the button at
   *  the very bottom, space-between shoves a stray direct child down, which
   *  reads as "disappeared". So when there's no Forecast to anchor against, we
   *  append into the TopContent group to stack with the native icons. */
  function railIconGroup(): Element | null {
    const rail = document.querySelector(RAIL_SELECTOR);
    if (!rail) return null;
    return (
      rail.querySelector('[class*="TopContent"]') ??
      rail.querySelector('[class*="SideBarContainer"]')?.firstElementChild ??
      rail.querySelector('[class*="ClickawayOverride"]')?.firstElementChild ??
      rail
    );
  }

  /** True when the button is sitting where it should be RIGHT NOW. The native
   * rail always wins; the fixed fallback is only "correct" when there is no rail
   * on the page at all. This is what lets the observer migrate the button into
   * the rail when FACEIT mounts it late (after the fallback has already shown)
   * and keeps it among the icons when Forecast is disabled. */
  function isCorrectlyPlaced(): boolean {
    if (!btn.isConnected) return false;
    const fc = document.getElementById(FORECAST_BTN_ID);
    if (fc) return btn.parentElement === fc.parentElement && btn.nextElementSibling === fc;
    const rail = document.querySelector(RAIL_SELECTOR);
    if (!rail) return fallbackActive; // no rail → fixed fallback is the resting spot
    if (fallbackActive) return false; // rail exists now → migrate out of fallback
    const group = railIconGroup();
    return group ? group.contains(btn) : rail.contains(btn);
  }

  /** Try to insert into the native rail. Returns true if it now lives there. */
  function placeInRail(): boolean {
    const fc = document.getElementById(FORECAST_BTN_ID);
    if (fc?.parentElement) {
      if (btn.parentElement === fc.parentElement && btn.nextElementSibling === fc) return true;
      fc.parentElement.insertBefore(btn, fc);
      return true;
    }
    const group = railIconGroup();
    if (group) {
      if (btn.parentElement === group && btn === group.lastElementChild) return true;
      group.appendChild(btn);
      return true;
    }
    return false;
  }

  function clearFallback(): void {
    if (!fallbackActive) return;
    fallbackActive = false;
    btn.classList.remove("prefire-fallback");
  }

  function mountFallback(): void {
    if (destroyed) return;
    // Prefer the rail if it appeared in the meantime.
    if (placeInRail()) {
      clearFallback();
      return;
    }
    fallbackActive = true;
    btn.classList.add("prefire-fallback");
    // Guard <body>, at document_start it may not be parsed yet (consistent with
    // settings-panel's appendToBody). A fixed element on <html> works fine.
    if (!btn.isConnected) (document.body ?? document.documentElement).appendChild(btn);
  }

  function reconcile(): void {
    if (destroyed) return;
    // Always prefer the native rail. Placing succeeds once the rail (or the
    // Forecast anchor) exists, which also migrates the button out of the fixed
    // fallback when FACEIT mounts the rail late.
    if (placeInRail()) clearFallback();
  }

  // Initial placement.
  reconcile();

  // Re-place on SPA re-renders. Debounced with setTimeout, NOT requestAnimation
  // Frame: rAF is paused while the tab is in the background, so an rAF-based
  // recovery would silently fail to re-add the button whenever FACEIT re-renders
  // the rail while the user is looking at another tab.
  let scheduled = false;
  const schedule = (): void => {
    if (scheduled || destroyed) return;
    scheduled = true;
    window.setTimeout(() => {
      scheduled = false;
      if (!destroyed && !isCorrectlyPlaced()) reconcile();
    }, 120);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // Safety net: a low-frequency poll guarantees the button self-heals (re-docks
  // into the rail, migrates out of fallback, or re-appears if FACEIT wiped it)
  // even if the observer misses a mutation or the tab was backgrounded. Cheap,
  // a couple of querySelectors every 2s.
  const healInterval = window.setInterval(() => {
    if (!destroyed && !isCorrectlyPlaced()) reconcile();
  }, 2000);

  // If the rail never shows up, pin a fixed fallback so settings stay reachable.
  const fallbackTimer = window.setTimeout(() => {
    reconcile();
    if (!btn.isConnected) mountFallback();
  }, FALLBACK_AFTER_MS);

  return {
    relocalize(title: string): void {
      btn.title = title;
      btn.setAttribute("aria-label", title);
    },
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearTimeout(fallbackTimer);
      window.clearInterval(healInterval);
      window.clearInterval(onlinePollInterval);
      btn.remove();
    },
  };
}
