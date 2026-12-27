import {
  INJECTED_ATTR_SELECTOR_LIST,
  INJECTED_HOST_ID_SELECTOR_LIST,
  LIMIT_NOTICE_ATTR,
  LIMIT_NOTICE_ID,
} from "./injected-attrs";
import { FONT_SANS } from "../../shared/fonts";

export { LIMIT_NOTICE_ATTR, LIMIT_NOTICE_ID };
const ACTION_FAILED_TITLES = ["action failed"];
const ACTION_FAILED_BODY_RE =
  /мы не смогли выполнить ваше действие|we couldn'?t (?:complete|perform) your action/i;
const OWN_UI_SELECTOR = [...INJECTED_ATTR_SELECTOR_LIST, ...INJECTED_HOST_ID_SELECTOR_LIST].join(",");
const USER_CONTENT_SELECTOR =
  '[class*="Chat"],[class*="Message"],[class*="Nickname"],[class*="Comment"]';
const SCAN_INTERVAL_MS = 3000;
const NOTICE_COOLDOWN_MS = 30 * 60 * 1000;
const NOTICE_HIDE_MS = 20000;
const SHOWN_AT_KEY = "prefire.limitNotice.shownAt";

export function findActionFailedDialog(root: ParentNode): HTMLElement | null {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,div,span,p"))) {
    if (el.childElementCount !== 0) continue;
    const text = (el.textContent ?? "").trim().toLowerCase();
    if (!text) continue;
    const hit = ACTION_FAILED_TITLES.includes(text) || ACTION_FAILED_BODY_RE.test(text);
    if (!hit) continue;
    if (el.closest(OWN_UI_SELECTOR)) continue;
    if (el.closest(USER_CONTENT_SELECTOR)) continue;
    return el;
  }
  return null;
}

export interface RateLimitNoticeStrings {
  title: string;
  body: string;
  settingsLabel: string;
  closeLabel: string;
}

export interface RateLimitNoticeOptions {
  strings: RateLimitNoticeStrings;
  onOpenSettings: () => void;
}

export interface RateLimitNoticeHandle {
  destroy(): void;
}
const CSS = `
:host { all: initial; }
.ln {
  position: fixed; top: 22px; left: 50%; transform: translate(-50%, -10px);
  z-index: 2147483647;
  box-sizing: border-box; width: min(460px, calc(100vw - 32px));
  padding: 14px 16px;
  background: #1e1e1e;
  border: 1px solid rgba(241, 241, 241, 0.12);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0,0,0,.45);
  -webkit-font-smoothing: antialiased;
  font-family: ${FONT_SANS};
  color: #fff;
  opacity: 0; transition: opacity .2s ease, transform .2s ease;
}
@media (prefers-reduced-motion: reduce) { .ln { transition: none; } }
.ln.in { opacity: 1; transform: translate(-50%, 0); }
.ln-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ln-title { font-size: 14.5px; font-weight: 700; }
.ln-x {
  all: unset; cursor: pointer; color: #a7a7a7; font-size: 16px; line-height: 1;
  padding: 2px 5px; border-radius: 6px;
}
.ln-x:hover { color: #fff; background: rgba(255,255,255,.08); }

.ln-x:focus-visible, .ln-btn:focus-visible { outline: 2px solid #ffa161; outline-offset: 2px; }
.ln-body { margin-top: 6px; font-size: 12.5px; line-height: 1.55; color: #ccc; }
.ln-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.ln-btn {
  all: unset; cursor: pointer; padding: 8px 14px; border-radius: 4px; text-transform: uppercase;
  font-size: 12px; font-weight: 700; line-height: 16px;
}
.ln-btn.primary { background: var(--pf-accent, #ff4b00); color: var(--pf-accent-ink, #f1f1f1); }
.ln-btn.primary:hover { background: var(--pf-accent-hover, #ff6a1f); }
.ln-btn.ghost { color: #ccc; border: 1px solid rgba(255,255,255,.18); }
.ln-btn.ghost:hover { color: #fff; border-color: rgba(255,255,255,.35); }
`;

function readShownAt(): Promise<number> {
  return new Promise((resolve) => {
    try {
      void chrome.storage.local.get(SHOWN_AT_KEY).then((got) => {
        const v = (got as Record<string, unknown>)?.[SHOWN_AT_KEY];
        resolve(typeof v === "number" ? v : 0);
      });
    } catch {
      resolve(0);
    }
  });
}

function writeShownAt(at: number): void {
  try {
    void chrome.storage.local.set({ [SHOWN_AT_KEY]: at });
  } catch {}
}

export function mountRateLimitNotice(opts: RateLimitNoticeOptions): RateLimitNoticeHandle {
  let host: HTMLElement | null = null;
  let hideTimer = 0;
  let lastShownAt = 0;
  let destroyed = false;
  void readShownAt().then((at) => {
    lastShownAt = Math.max(lastShownAt, at);
  });

  function removeNotice(): void {
    window.clearTimeout(hideTimer);
    host?.remove();
    host = null;
  }

  function showNotice(): void {
    removeNotice();

    const s = opts.strings;
    host = document.createElement("div");
    host.id = LIMIT_NOTICE_ID;
    host.setAttribute(LIMIT_NOTICE_ATTR, "");

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;

    const card = document.createElement("div");
    card.className = "ln";
    card.setAttribute("role", "alert");

    const head = document.createElement("div");
    head.className = "ln-head";

    const title = document.createElement("div");
    title.className = "ln-title";
    title.textContent = s.title;

    const x = document.createElement("button");
    x.className = "ln-x";
    x.type = "button";
    x.textContent = "✕";
    x.setAttribute("aria-label", s.closeLabel);
    x.addEventListener("click", removeNotice);
    head.append(title, x);

    const body = document.createElement("div");
    body.className = "ln-body";
    body.textContent = s.body;

    const actions = document.createElement("div");
    actions.className = "ln-actions";

    const settingsBtn = document.createElement("button");
    settingsBtn.className = "ln-btn primary";
    settingsBtn.type = "button";
    settingsBtn.textContent = s.settingsLabel;
    settingsBtn.addEventListener("click", () => {
      removeNotice();
      opts.onOpenSettings();
    });

    const closeBtn = document.createElement("button");
    closeBtn.className = "ln-btn ghost";
    closeBtn.type = "button";
    closeBtn.textContent = s.closeLabel;
    closeBtn.addEventListener("click", removeNotice);
    actions.append(settingsBtn, closeBtn);
    card.append(head, body, actions);
    shadow.append(style, card);
    document.body.appendChild(host);
    requestAnimationFrame(() => card.classList.add("in"));
    hideTimer = window.setTimeout(removeNotice, NOTICE_HIDE_MS);
  }

  function check(): void {
    if (destroyed || host) return;
    if (Date.now() - lastShownAt < NOTICE_COOLDOWN_MS) return;
    if (!findActionFailedDialog(document)) return;
    lastShownAt = Date.now();
    writeShownAt(lastShownAt);
    showNotice();
  }

  let rafHandle: number | null = null;
  const scheduleCheck = (): void => {
    if (destroyed || rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      check();
    });
  };

  const observer = new MutationObserver(scheduleCheck);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });

  const intervalId = window.setInterval(check, SCAN_INTERVAL_MS);
  return {
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearInterval(intervalId);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      removeNotice();
    },
  };
}
