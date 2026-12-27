import overlayCss from "./overlay.css?inline";
import { AGG_METER_CSS } from "../../render/agg-meter";
import { LEVEL_RING_CSS } from "../../render/level-ring";
import { escapeText } from "../../shared/sanitize";
import { CONTEXT_INVALIDATED_ERROR, sendMessage } from "../../shared/messaging";
import { t } from "../../shared/i18n";
import { OVERLAY_HOST_ID as HOST_ID } from "./injected-attrs";
import { PREFIRE_BRAND_CSS, prefireBetaBadgeHtml, prefireMarkSvg, prefireWordmarkHtml } from "./brand";

export interface OverlayShell {
  host: HTMLElement;
  shadow: ShadowRoot;
  body: HTMLElement;
  setStatus(state: "ok" | "warn" | "err" | "neutral", text: string): void;
  setTitle(text: string): void;
  destroy(): void;
}

export interface OverlayShellConfig {
  onClose?: () => void;
  title?: string;
}

export function mountOverlayShell(config: OverlayShellConfig = {}): OverlayShell {
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();
  const host = document.createElement("div");
  host.id = HOST_ID;
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = overlayCss + AGG_METER_CSS + LEVEL_RING_CSS + PREFIRE_BRAND_CSS;
  shadow.appendChild(style);

  const shell = document.createElement("div");
  shell.className = "shell";
  shadow.appendChild(shell);

  const head = document.createElement("div");
  head.className = "head";
  shell.appendChild(head);

  const brand = document.createElement("div");
  brand.className = "brand";
  brand.innerHTML = `${prefireMarkSvg("overlay", 20)}${prefireWordmarkHtml()}${prefireBetaBadgeHtml()}<div class="brand-suffix"></div>`;

  const brandSuffix = brand.querySelector<HTMLDivElement>(".brand-suffix")!;
  const applyTitle = (text: string): void => {
    const match = text.match(/^\s*prefire\s*[—–\-·:]?\s*(.*)$/i);
    brandSuffix.textContent = match ? match[1] : text;
  };
  applyTitle(config.title ?? "Prefire");
  head.appendChild(brand);

  const statusPill = document.createElement("span");
  statusPill.className = "status-pill";
  statusPill.innerHTML = `<span class="dot"></span>${escapeText(t("status.idle"))}`;
  head.appendChild(statusPill);

  const spacer = document.createElement("div");
  spacer.className = "head-spacer";
  head.appendChild(spacer);

  const dockBtn = makeIconBtn(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/></svg>`,
    t("shell.dockToLeft"),
  );
  dockBtn.classList.add("dock-btn");
  head.appendChild(dockBtn);

  const DOCK_KEY = "prefire.dockSide";
  let dockSide: "left" | "right" = "right";
  try {
    if (localStorage.getItem(DOCK_KEY) === "left") dockSide = "left";
  } catch {}
  const navSelector = 'aside nav a[href*="/matchmaking"]';
  let navigation: HTMLElement | null = null;
  const applyDock = (): void => {
    const vw = document.documentElement.clientWidth;
    navigation =
      dockSide === "left" ? (document.querySelector(navSelector)?.closest("aside") ?? null) : null;

    const rect = navigation?.getBoundingClientRect();
    const inset =
      rect && rect.left < 16 && rect.width > 0 && rect.right < vw / 2 ? Math.ceil(rect.right) : 0;
    const shift = Math.max(0, vw - shell.offsetWidth - 28 - inset);
    shell.style.setProperty("--dock-shift", `-${shift}px`);
    shell.classList.toggle("dock-left", dockSide === "left");
    dockBtn.classList.toggle("flipped", dockSide === "left");

    const label = dockSide === "left" ? t("shell.dockToRight") : t("shell.dockToLeft");
    dockBtn.setAttribute("aria-label", label);
    dockBtn.title = label;
  };
  dockBtn.addEventListener("click", () => {
    dockSide = dockSide === "left" ? "right" : "left";
    try {
      localStorage.setItem(DOCK_KEY, dockSide);
    } catch {}
    applyDock();
  });

  let resizeQueued = false;
  const onResize = (): void => {
    if (!host.isConnected) {
      window.removeEventListener("resize", onResize);
      return;
    }
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => {
      resizeQueued = false;
      if (dockSide === "left") applyDock();
    });
  };
  window.addEventListener("resize", onResize);

  const navObserver = new MutationObserver((changes) => {
    if (!host.isConnected) {
      navObserver.disconnect();
      window.removeEventListener("resize", onResize);
      return;
    }
    // The sidebar may mount after the overlay or be replaced during navigation.
    if (dockSide !== "left" || navigation?.isConnected) return;
    if (navigation) {
      onResize();
      return;
    }
    const addedSidebar = changes.some((change) =>
      Array.from(change.addedNodes).some(
        (node) =>
          node instanceof Element && (node.matches(navSelector) || node.querySelector(navSelector)),
      ),
    );
    if (addedSidebar) onResize();
  });
  navObserver.observe(document.body, { childList: true, subtree: true });

  const settingsBtn = makeIconBtn(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9 1.65 1.65 0 0 0 4.27 7.18l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
    t("common.settings"),
  );
  settingsBtn.addEventListener("click", () => {
    void sendMessage({ kind: "open_options" }).then((res) => {
      if (!res || res.ok || res.error === CONTEXT_INVALIDATED_ERROR) return;
      try {
        const url = chrome.runtime.getURL("src/options/options.html");
        window.open(url, "_blank");
      } catch {}
    });
  });
  head.appendChild(settingsBtn);

  const closeBtn = makeIconBtn(
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
    t("common.close"),
  );
  head.appendChild(closeBtn);

  const body = document.createElement("div");
  body.className = "body";
  shell.appendChild(body);
  shell.classList.add("no-anim");
  applyDock();
  requestAnimationFrame(() => shell.classList.remove("no-anim"));

  const destroy = () => {
    navObserver.disconnect();
    window.removeEventListener("resize", onResize);
    host.remove();
  };
  closeBtn.addEventListener("click", () => {
    if (config.onClose) {
      config.onClose();
    } else {
      destroy();
    }
  });
  shell.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Escape") closeBtn.click();
  });

  const setStatus = (state: "ok" | "warn" | "err" | "neutral", text: string): void => {
    statusPill.classList.remove("ok", "warn", "err");
    if (state !== "neutral") statusPill.classList.add(state);
    statusPill.innerHTML = `<span class="dot"></span>${escapeText(text)}`;
  };

  return { host, shadow, body, setStatus, setTitle: applyTitle, destroy };
}

function makeIconBtn(svg: string, label: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = "icon-btn";
  btn.type = "button";
  btn.setAttribute("aria-label", label);
  btn.title = label;
  btn.innerHTML = svg;
  return btn;
}
