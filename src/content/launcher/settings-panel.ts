import { ensureContextAlive } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import { SETTINGS_HOST_ID as HOST_ID } from "../shared/injected-attrs";
import { PREFIRE_BRAND_CSS, prefireMarkSvg, prefireWordmarkHtml } from "../shared/brand";
import { FONT_SANS } from "../../shared/fonts";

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
  box-sizing: border-box;
  width: min(840px, calc(100% - 24px));
  max-height: calc(100dvh - 24px);
  display: flex; flex-direction: column;
  background: #121212;
  border: 1px solid rgba(241,241,241,.12);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0,0,0,.5);
  overflow: hidden;
  transform: translateX(calc(100% + 20px));
  transition: transform .24s cubic-bezier(.4, 0, .2, 1);
  z-index: 2147483647;
  font-family: ${FONT_SANS};
}
:host(.${OPEN_CLASS}) .pf-backdrop { opacity: 1; pointer-events: auto; }
:host(.${OPEN_CLASS}) .pf-panel { transform: translateX(0); }
.pf-head {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 8px;
  height: 48px; padding: 0 8px 0 16px;
  background: #1e1e1e;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  color: #fff;
}
.pf-brand { display: flex; align-items: center; gap: 7px; flex: 0 0 auto; }
.pf-brand svg { display: block; }
.pf-public { color:#ff8857; font-size:10px; font-weight:700; letter-spacing:.08em; }
.pf-title-suffix {
  font-size: 14px; font-weight: 700; color: #f1f1f1;
  padding-left: 10px; border-left: 1px solid rgba(255, 255, 255, 0.12);
}
.pf-spacer { flex: 1 1 auto; }
.pf-close {
  all: unset; box-sizing: border-box;
  flex: none; width: 32px; height: 32px;
  display: flex; align-items: center; justify-content: center;
  border-radius: 4px; cursor: pointer; color: #a7a7a7;
  transition: background .12s ease, color .12s ease;
}
.pf-close:hover { background: rgba(255, 255, 255, 0.08); color: #fff; }
.pf-close:focus-visible { outline: 2px solid #ffa161; outline-offset: 1px; }
.pf-frame {
  flex: 0 1 auto; width: 100%; min-height: 0; border: 0; background: #121212;
  display: block; height: 460px;
  transition: height .2s ease;
}
@media (max-width: 320px) {
  .pf-head { gap: 4px; padding: 0 4px 0 8px; }
  .pf-title-suffix { padding-left: 6px; overflow-wrap: anywhere; }
}
@media (prefers-reduced-motion: reduce) {
  .pf-panel, .pf-frame, .pf-close, .pf-backdrop { transition: none; }
}
${PREFIRE_BRAND_CSS}
`;

const CLOSE_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>`;

export interface SettingsPanel {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  relocalize(): void;
  destroy(): void;
}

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
  panel.inert = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("launcher.settingsTitle"));
  panel.setAttribute("aria-modal", "true");
  panel.innerHTML = `
    <header class="pf-head">
      <span class="pf-brand">${prefireMarkSvg("settings-drawer", 18)}${prefireWordmarkHtml()}<span class="pf-public">PUBLIC</span></span>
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
  let returnFocus: HTMLElement | null = null;

  function ensureFrame(): void {
    if (frameLoaded) return;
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
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.inert = false;
    ensureFrame();
    host.classList.add(OPEN_CLASS);
    document.addEventListener("keydown", onKeydown, true);
    closeBtn.focus();
  }

  function close(): void {
    if (!open) return;
    open = false;
    panel.inert = true;
    host.classList.remove(OPEN_CLASS);
    document.removeEventListener("keydown", onKeydown, true);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }

  backdrop.addEventListener("click", close);
  closeBtn.addEventListener("click", close);

  function onMessage(ev: MessageEvent): void {
    // A page can host multiple frames. Only this drawer's frame controls its height and visibility.
    if (!iframe.contentWindow || ev.source !== iframe.contentWindow) return;
    const data = ev.data as {
      type?: string;
      height?: number;
    } | null;
    if (data?.type === "prefire-options-close") {
      close();
      return;
    }
    if (!data || data.type !== "prefire-options-height" || typeof data.height !== "number") return;
    if (Number.isFinite(data.height)) iframe.style.height = `${Math.max(140, data.height)}px`;
  }

  window.addEventListener("message", onMessage);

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
