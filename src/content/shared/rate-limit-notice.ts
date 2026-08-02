/**
 * Detector for FACEIT's "Action failed" dialog. When FACEIT shows it because
 * the session has hit its request limit, the extension raises its own notice
 * alongside, explaining that the limit is shared across the whole session and
 * is consumed by extensions polling FACEIT, and suggesting turning off other
 * extensions or some of Prefire's own features in the settings.
 *
 * The notice is shown at most once per cooldown, which is persisted to storage
 * and survives reloads, so a burst of errors does not turn it into spam.
 * Strings arrive as parameters (this module has no i18n), and chrome.* is used
 * only for storage and only inside try/catch: without it the cooldown lives in
 * page memory.
 */

import {
  INJECTED_ATTR_SELECTOR_LIST,
  INJECTED_HOST_ID_SELECTOR_LIST,
  LIMIT_NOTICE_ATTR,
  LIMIT_NOTICE_ID,
} from "./injected-attrs";

export { LIMIT_NOTICE_ATTR, LIMIT_NOTICE_ID };

/** FACEIT's dialog title, which stays in English in a localised UI too. */
const ACTION_FAILED_TITLES = ["action failed"];
/** The localised dialog body, in case the title is ever translated. */
const ACTION_FAILED_BODY_RE =
  /мы не смогли выполнить ваше действие|we couldn'?t (?:complete|perform) your action/i;

const OWN_UI_SELECTOR = [
  ...INJECTED_ATTR_SELECTOR_LIST,
  ...INJECTED_HOST_ID_SELECTOR_LIST,
].join(",");

/**
 * Text written by USERS THEMSELVES. Without this filter anyone in a lobby could
 * type "Action failed" into chat and raise the rate-limit notice for everyone
 * running Prefire, burning its half-hour cooldown so that a real error could no
 * longer be shown afterwards.
 */
const USER_CONTENT_SELECTOR =
  '[class*="Chat"],[class*="Message"],[class*="Nickname"],[class*="Comment"]';

const SCAN_INTERVAL_MS = 3000;
const NOTICE_COOLDOWN_MS = 30 * 60 * 1000;
const NOTICE_HIDE_MS = 20_000;
const SHOWN_AT_KEY = "prefire.limitNotice.shownAt";

/** The leaf element with the exact dialog text, outside the extension's own
 *  UI. A pure function, tested directly. */
export function findActionFailedDialog(root: ParentNode): HTMLElement | null {
  for (const el of Array.from(
    root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,div,span,p"),
  )) {
    if (el.childElementCount !== 0) continue;
    const text = (el.textContent ?? "").trim().toLowerCase();
    if (!text) continue;
    const hit =
      ACTION_FAILED_TITLES.includes(text) || ACTION_FAILED_BODY_RE.test(text);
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
  /** Open the Prefire settings drawer. */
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
  background: #0d0d11;
  border: 1px solid rgba(255, 90, 31, 0.65);
  border-radius: 13px;
  box-shadow: 0 1px 2px rgba(0,0,0,.3), 0 14px 40px rgba(0,0,0,.65), 0 0 0 1px rgba(255,90,31,.15);
  -webkit-font-smoothing: antialiased;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  color: #fff;
  opacity: 0; transition: opacity .2s ease, transform .2s ease;
}
.ln.in { opacity: 1; transform: translate(-50%, 0); }
.ln-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ln-title { font-size: 14.5px; font-weight: 700; }
.ln-x {
  all: unset; cursor: pointer; color: #8b8b93; font-size: 16px; line-height: 1;
  padding: 2px 5px; border-radius: 6px;
}
.ln-x:hover { color: #fff; background: rgba(255,255,255,.08); }
/* all:unset also removes the user-agent focus ring, so it is restored
   explicitly; otherwise the notice's buttons take keyboard focus invisibly. */
.ln-x:focus-visible, .ln-btn:focus-visible { outline: 2px solid #ffa161; outline-offset: 2px; }
.ln-body { margin-top: 6px; font-size: 12.5px; line-height: 1.55; color: #b5b5b5; }
.ln-actions { display: flex; gap: 8px; margin-top: 11px; }
.ln-btn {
  all: unset; cursor: pointer; padding: 7px 13px; border-radius: 999px;
  font-size: 12px; font-weight: 700; line-height: 1;
}
.ln-btn.primary { background: #ff5500; color: #000; }
.ln-btn.primary:hover { background: #ff6a1f; }
.ln-btn.ghost { color: #b5b5b5; border: 1px solid rgba(255,255,255,.18); }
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
  } catch {
    /* page memory is the only cooldown available */
  }
}

/**
 * Watch for FACEIT's dialog and show the notice at most once per
 * NOTICE_COOLDOWN_MS. Returns a handle so it can be torn down with the launcher.
 */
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

  // Mutations are coalesced into one scan per frame: a full walk on every
  // mutation batch is too expensive for a site-wide script.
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
  console.info("[Prefire] limit-notice watcher armed");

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
