/**
 * Right-hand slide-out settings drawer, opened from the rail launcher button.
 *
 * The drawer lives in its own Shadow DOM (so FACEIT's styles can't leak in) and
 * embeds the extension's own options page in an iframe, the same pattern the
 * neighbouring FACEIT extensions use for their panels. This reuses the entire
 * existing options UI and persistence with zero duplication; `options.html` must
 * be listed in `web_accessible_resources` for faceit.com so the page is allowed
 * to frame it.
 */

import { ensureContextAlive } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import { SETTINGS_HOST_ID as HOST_ID } from "../shared/injected-attrs";
import {
  PREFIRE_BRAND_CSS,
  prefireMarkSvg,
  prefireWordmarkHtml,
} from "../shared/brand";

const OPEN_CLASS = "is-open";
const OPTIONS_PATH = "src/options/options.html";

const PANEL_CSS = `
:host { all: initial; }
.pf-backdrop {
  position: fixed; inset: 0;
  background: rgba(0, 0, 0, 0.5);
  opacity: 0; pointer-events: none;
  transition: opacity .2s ease;
  z-index: 2147483646;
}
.pf-panel {
  position: fixed; top: 12px; right: 12px;
  width: min(840px, 96vw);
  max-height: calc(100vh - 24px);
  display: flex; flex-direction: column;
  background: #0a0a0a;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.6);
  overflow: hidden;
  transform: translateX(calc(100% + 20px));
  transition: transform .24s cubic-bezier(.4, 0, .2, 1);
  z-index: 2147483647;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
}
:host(.${OPEN_CLASS}) .pf-backdrop { opacity: 1; pointer-events: auto; }
:host(.${OPEN_CLASS}) .pf-panel { transform: translateX(0); }
.pf-head {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 8px;
  height: 48px; padding: 0 10px 0 14px;
  background: #131313;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  color: #fff;
}
.pf-brand { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; }
.pf-brand svg { display: block; }
.pf-title-suffix {
  font-size: 12.5px; font-weight: 600; color: #9a9a9a;
  padding-left: 10px; border-left: 1px solid rgba(255, 255, 255, 0.12);
}
.pf-spacer { flex: 1 1 auto; }
.pf-close {
  all: unset; box-sizing: border-box;
  width: 30px; height: 30px;
  display: flex; align-items: center; justify-content: center;
  border-radius: 6px; cursor: pointer; color: #b5b5b5;
  transition: background .12s ease, color .12s ease;
}
.pf-close:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
.pf-close:focus-visible { outline: 2px solid #ffa161; outline-offset: 1px; }
.pf-frame {
  flex: 0 1 auto; width: 100%; border: 0; background: #0a0a0a;
  display: block; height: 460px;
  transition: height .2s ease;
}
${PREFIRE_BRAND_CSS}
`;

const CLOSE_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`;

export interface SettingsPanel {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  /** Re-localise the drawer chrome (header, close button, frame title) in place
   *  after a live language change, without tearing the panel down, so an open
   *  drawer stays open. The framed options page re-localises itself. */
  relocalize(): void;
  destroy(): void;
}

/** Append to <body>, or as soon as it's parsed, the launcher runs at
 * document_start, where <body> may not exist yet. */
function appendToBody(el: HTMLElement): void {
  if (document.body) {
    document.body.appendChild(el);
    return;
  }
  const obs = new MutationObserver(() => {
    if (document.body) {
      obs.disconnect();
      document.body.appendChild(el);
    }
  });
  obs.observe(document.documentElement, { childList: true });
}

export function createSettingsPanel(): SettingsPanel {
  document.getElementById(HOST_ID)?.remove();

  const host = document.createElement("div");
  host.id = HOST_ID;
  appendToBody(host);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  shadow.appendChild(style);

  const backdrop = document.createElement("div");
  backdrop.className = "pf-backdrop";

  const panel = document.createElement("aside");
  panel.className = "pf-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("launcher.settingsTitle"));
  panel.setAttribute("aria-modal", "true");
  // The shared brand lockup (mark plus wordmark) comes from shared/brand.ts;
  // the "Settings" suffix is muted, matching overlay-shell.
  panel.innerHTML = `
    <header class="pf-head">
      <span class="pf-brand">${prefireMarkSvg("settings-drawer", 18)}${prefireWordmarkHtml()}</span>
      <span class="pf-title-suffix">${t("common.settings")}</span>
      <span class="pf-spacer"></span>
      <button type="button" class="pf-close" aria-label="${t("common.close")}">${CLOSE_SVG}</button>
    </header>
    <iframe class="pf-frame" title="${t("launcher.settingsTitle")}" referrerpolicy="no-referrer"></iframe>
  `;

  shadow.append(backdrop, panel);

  const iframe = panel.querySelector<HTMLIFrameElement>(".pf-frame")!;
  const closeBtn = panel.querySelector<HTMLButtonElement>(".pf-close")!;
  const titleSuffix = panel.querySelector<HTMLSpanElement>(".pf-title-suffix")!;

  let open = false;
  let frameLoaded = false;

  function ensureFrame(): void {
    if (frameLoaded) return;
    // Orphaned script: chrome.runtime.getURL throws once the extension is
    // reloaded under this tab. The probe fires the module-wide invalidation
    // teardown, which destroys this drawer (and the rail chip), bail quietly.
    if (!ensureContextAlive()) return;
    frameLoaded = true;
    iframe.src = chrome.runtime.getURL(OPTIONS_PATH);
  }

  function onKeydown(ev: KeyboardEvent): void {
    if (ev.key === "Escape" && open) {
      ev.stopPropagation();
      close();
    }
  }

  function openPanel(): void {
    if (open) return;
    open = true;
    ensureFrame();
    host.classList.add(OPEN_CLASS);
    document.addEventListener("keydown", onKeydown, true);
    closeBtn.focus();
  }

  function close(): void {
    if (!open) return;
    open = false;
    host.classList.remove(OPEN_CLASS);
    document.removeEventListener("keydown", onKeydown, true);
  }

  backdrop.addEventListener("click", close);
  closeBtn.addEventListener("click", close);

  // The framed options page reports its natural content height so the panel can
  // hug its content instead of standing full-height. Clamp to the visible area
  // (the iframe scrolls internally if a section is taller than the viewport).
  function onMessage(ev: MessageEvent): void {
    if (ev.source !== iframe.contentWindow) return;
    const data = ev.data as { type?: string; height?: number } | null;
    if (!data || data.type !== "prefire-options-height" || typeof data.height !== "number") return;
    const maxFrame = window.innerHeight - 24 /* margins */ - 48 /* header */ - 2;
    iframe.style.height = `${Math.min(Math.max(140, data.height), maxFrame)}px`;
  }
  window.addEventListener("message", onMessage);

  // Re-localise the static drawer chrome in place. Called by the launcher on a
  // live language change instead of a destroy+recreate, recreating would close
  // an open drawer (the "extension closes itself when I switch language" bug).
  // The framed options page handles its own re-localisation.
  function relocalize(): void {
    panel.setAttribute("aria-label", t("launcher.settingsTitle"));
    titleSuffix.textContent = t("common.settings");
    closeBtn.setAttribute("aria-label", t("common.close"));
    iframe.title = t("launcher.settingsTitle");
  }

  return {
    open: openPanel,
    close,
    relocalize,
    toggle(): void {
      if (open) close();
      else openPanel();
    },
    isOpen(): boolean {
      return open;
    },
    destroy(): void {
      document.removeEventListener("keydown", onKeydown, true);
      window.removeEventListener("message", onMessage);
      host.remove();
    },
  };
}
