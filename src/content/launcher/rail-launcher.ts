import { FONT_SANS } from "../../shared/fonts";
import { prefireMarkSvg } from "../shared/brand";
import { LAUNCHER_ID as BTN_ID, LAUNCHER_STYLE_ID as STYLE_ID } from "../shared/injected-attrs";
import { svgIcon } from "../shared/lucide";

const RAIL_SELECTOR = '[class*="AccountSidebarHolder"]';
const FALLBACK_AFTER_MS = 1500;
const PREFIRE_MARK_SVG = prefireMarkSvg("rail", 30);
const SETTINGS_ICON = svgIcon(
  '<path d="M4 5h8m4 0h4M4 12h2m4 0h10M4 19h8m4 0h4"/>' +
    '<circle cx="14" cy="5" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="14" cy="19" r="2"/>',
  16,
  "prefire-settings-icon",
);

const BUTTON_CSS = `
#${BTN_ID} {
  all: unset; width: 44px; height: 44px; margin: 0 10px 10px;
  box-sizing: border-box; border-radius: 8px;
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; position: relative; flex: 0 0 auto;
  background: #131313;
  border: 1px solid rgba(255, 255, 255, 0.08);
  transition: background-color .15s ease, color .15s ease, border-color .15s ease;
  -webkit-tap-highlight-color: transparent;
}
#${BTN_ID}:hover { background:#252525; border-color:rgba(255,255,255,.16); }
#${BTN_ID}:focus-visible { outline:2px solid #ff4b00; outline-offset:2px; }
#${BTN_ID} svg { display:block; flex:none; pointer-events:none; }
#${BTN_ID} .prefire-label, #${BTN_ID} .prefire-settings-icon { display:none; }
#${BTN_ID}.prefire-nav {
  width:100%; min-width:0; height:40px; margin:0; padding:8px 12px;
  justify-content:flex-start; gap:8px; border:0;
  background:rgba(241,241,241,.05); color:#ccc;
  font:700 14px/20px ${FONT_SANS};
}
#${BTN_ID}.prefire-nav:hover { background:rgba(241,241,241,.1); color:#f1f1f1; }
#${BTN_ID}.prefire-nav:active { background:rgba(241,241,241,.14); }
#${BTN_ID}.prefire-nav > svg:first-child { width:16px; height:16px; }
#${BTN_ID}.prefire-nav .prefire-label { display:block; margin-right:auto; }
#${BTN_ID}.prefire-nav .prefire-settings-icon { display:block; color:#a7a7a7; }
@media (prefers-reduced-motion: reduce) { #${BTN_ID} { transition:none; } }
#${BTN_ID}.prefire-fallback {
  position: fixed; right: 12px; bottom: 84px; margin: 0;
  z-index: 2147483646;
}
`;

export interface RailLauncher {
  relocalize(title: string): void;
  destroy(): void;
}

export interface RailLauncherConfig {
  title?: string;
  onClick: () => void;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = BUTTON_CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

function visible(el: HTMLElement): boolean {
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true });
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

function faceitNavigationAnchor(): HTMLAnchorElement | null {
  // Match neighboring routes so the launcher also works with translated navigation labels.
  for (const missions of document.querySelectorAll<HTMLAnchorElement>(
    'aside nav a[href*="/missions"]',
  )) {
    if (missions.origin !== location.origin) continue;
    const route = missions.pathname.match(/^(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?)missions\/?$/i);
    if (!route) continue;
    const nav = missions.closest("nav")!;
    const hasStats = Array.from(missions.parentElement!.children).some(
      (entry) =>
        entry instanceof HTMLAnchorElement &&
        entry.origin === location.origin &&
        entry.pathname.replace(/\/$/, "") === route[1] + "stats",
    );
    if (hasStats && nav.querySelector('a[href*="/matchmaking"]') && visible(missions)) return missions;
  }
  return null;
}

export function mountRailLauncher(config: RailLauncherConfig): RailLauncher {
  document.getElementById(BTN_ID)?.remove();
  ensureStyle();

  const btn = document.createElement("button");
  btn.id = BTN_ID;
  btn.type = "button";
  btn.setAttribute("aria-haspopup", "dialog");
  btn.title = config.title ?? "Prefire";
  btn.setAttribute("aria-label", config.title ?? "Prefire");
  btn.innerHTML = PREFIRE_MARK_SVG + '<span class="prefire-label">Prefire</span>' + SETTINGS_ICON;
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    config.onClick();
  });

  let destroyed = false;
  let fallbackReady = false;

  function railIconGroup(): Element | null {
    const rail = document.querySelector<HTMLElement>(RAIL_SELECTOR);
    if (!rail || !visible(rail)) return null;
    return (
      rail.querySelector('[class*="TopContent"]') ??
      rail.querySelector('[class*="SideBarContainer"]')?.firstElementChild ??
      rail.querySelector('[class*="ClickawayOverride"]')?.firstElementChild ??
      rail
    );
  }

  function reconcile(): void {
    if (destroyed) return;
    const missions = faceitNavigationAnchor();
    btn.classList.toggle("prefire-nav", !!missions);
    if (missions) {
      btn.classList.remove("prefire-fallback");
      if (
        btn.parentElement !== missions.parentElement ||
        !(missions.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)
      ) {
        missions.after(btn);
      }
      return;
    }
    const group = railIconGroup();
    if (group) {
      btn.classList.remove("prefire-fallback");
      if (btn.parentElement !== group) group.appendChild(btn);
      return;
    }
    if (!fallbackReady) return;
    btn.classList.add("prefire-fallback");

    const parent = document.body ?? document.documentElement;
    if (btn.parentElement !== parent) parent.appendChild(btn);
  }

  reconcile();

  let scheduled: number | undefined;
  const schedule = (): void => {
    if (scheduled !== undefined || destroyed) return;
    scheduled = window.setTimeout(() => {
      scheduled = undefined;
      reconcile();
    }, 120);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener("resize", schedule);

  // Responsive layouts can hide the navigation without adding or removing nodes.
  const visibilityCheck = window.setInterval(reconcile, 2_000);
  const fallbackTimer = window.setTimeout(() => {
    fallbackReady = true;
    reconcile();
  }, FALLBACK_AFTER_MS);
  return {
    relocalize(title: string): void {
      btn.title = title;
      btn.setAttribute("aria-label", title);
    },
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      window.clearTimeout(scheduled);
      window.clearTimeout(fallbackTimer);
      window.clearInterval(visibilityCheck);
      btn.remove();
      document.getElementById(STYLE_ID)?.remove();
    },
  };
}
