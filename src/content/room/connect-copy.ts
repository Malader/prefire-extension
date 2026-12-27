import { FONT_MONO, FONT_SANS } from "../../shared/fonts";

const OWN_UI_SELECTOR = "[data-prefire-connect-copy],[data-prefire-inline],[data-prefire-replay-panel]";
const UNTRUSTED_CONTEXT_SELECTOR =
  '[class*="Chat"],[class*="Message"],[class*="Nickname"],[class*="TeamName"],' +
  '[class*="FactionName"],[class*="Premade"],[class*="Party"],[class*="Comment"],' +
  '[role="log"],[role="textbox"],[contenteditable="true"]';

function inUntrustedContext(el: Element): boolean {
  return el.closest(OWN_UI_SELECTOR) !== null || el.closest(UNTRUSTED_CONTEXT_SELECTOR) !== null;
}

const MARKER_ATTR = "data-prefire-connect-copy";
export const CONNECT_TOAST_ID = "prefire-connect-toast";
const POLL_MS = 2000;
const TOAST_HIDE_MS = 4000;
const PASSWORD_CHARSET = "[A-Za-z0-9_.\\-]{1,63}";
const CONNECT_RE = new RegExp(
  `\\bconnect\\s+((?:\\d{1,3}\\.){3}\\d{1,3}:\\d{2,5})(?:\\s*;\\s*password\\s+(${PASSWORD_CHARSET}))?`,
  "i",
);
const STEAM_CONNECT_RE = new RegExp(
  `^steam:\\/\\/connect\\/((?:\\d{1,3}\\.){3}\\d{1,3}):(\\d{2,5})(?:\\/(${PASSWORD_CHARSET}))?`,
  "i",
);
const BARE_HOST_PORT_RE = /^((?:\d{1,3}\.){3}\d{1,3}):(\d{2,5})$/;

function isValidHostPort(ip: string, port: string): boolean {
  const octets = ip.split(".");
  if (octets.length !== 4 || !octets.every((o) => Number(o) <= 255)) return false;
  const p = Number(port);
  return p >= 1 && p <= 65535;
}

function buildCommand(hostPort: string, password?: string): string {
  return password ? `connect ${hostPort}; password ${password}` : `connect ${hostPort}`;
}

function matchConnectText(text: string): string | null {
  const m = CONNECT_RE.exec(text);
  if (!m) return null;
  const [ip, port] = m[1].split(":");
  if (!isValidHostPort(ip, port)) return null;
  return buildCommand(m[1], m[2]);
}

function findCommandInTree(root: ParentNode): string | null {
  const visit = (el: Element): string | null => {
    if (el.matches(OWN_UI_SELECTOR) || el.matches(UNTRUSTED_CONTEXT_SELECTOR)) return null;
    const tag = el.tagName;
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") {
      return null;
    }
    let own = "";
    for (let i = 0; i < el.childNodes.length; i++) {
      const n = el.childNodes[i];
      if (n.nodeType === Node.TEXT_NODE) own += n.nodeValue ?? "";
    }
    if (own) {
      const cmd = matchConnectText(own);
      if (cmd) return cmd;
    }
    for (let i = 0; i < el.children.length; i++) {
      const found = visit(el.children[i]);
      if (found) return found;
    }
    return null;
  };
  if (root instanceof Element) return visit(root);
  for (let i = 0; i < root.children.length; i++) {
    const found = visit(root.children[i]);
    if (found) return found;
  }
  return null;
}

export function extractConnectCommand(root: ParentNode): string | null {
  if (root instanceof Element && inUntrustedContext(root)) return null;
  for (const a of root.querySelectorAll("a[href^='steam://']")) {
    if (inUntrustedContext(a)) continue;
    const raw = a.getAttribute("href") ?? "";
    let href = raw;
    try {
      href = decodeURIComponent(raw);
    } catch {}
    const sm = STEAM_CONNECT_RE.exec(href);
    if (sm) {
      if (isValidHostPort(sm[1], sm[2])) return buildCommand(`${sm[1]}:${sm[2]}`, sm[3]);
      continue;
    }
    const cmd = matchConnectText(href);
    if (cmd) return cmd;
  }
  const textCmd = findCommandInTree(root);
  if (textCmd) return textCmd;
  for (const el of root.querySelectorAll("input, code, textarea")) {
    if (inUntrustedContext(el)) continue;
    const value =
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
        ? el.value
        : (el.textContent ?? "");

    const m = BARE_HOST_PORT_RE.exec(value.trim());
    if (m && isValidHostPort(m[1], m[2])) return buildCommand(`${m[1]}:${m[2]}`);
  }
  return null;
}

const TOAST_CSS = `
:host { all: initial; }
.pf-toast {
  position: fixed; top: 22px; left: 50%; transform: translate(-50%, -10px);
  z-index: 2147483647;
  box-sizing: border-box; min-width: 280px; max-width: 440px;
  padding: 13px 16px;
  background: #0d0d11;
  border: 1px solid rgba(255, 90, 31, 0.65);
  border-radius: 13px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 14px 40px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 90, 31, 0.15);
  -webkit-font-smoothing: antialiased;
  font-family: ${FONT_SANS};
  opacity: 0;
  transition: opacity .2s ease, transform .2s ease;
}
.pf-toast.in { opacity: 1; transform: translate(-50%, 0); }
.pf-title { font-size: 14.5px; font-weight: 700; color: #fff; }
.pf-sub { font-size: 12px; color: #b5b5b5; margin-top: 2px; }
.pf-cmd {
  margin-top: 9px; padding: 7px 10px;
  font-family: ${FONT_MONO};
  font-size: 12.5px; color: #ffa161;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  user-select: all; word-break: break-all;
}
`;

export interface ConnectCopyOptions {
  toastTitle: string;
  toastSub: string;
  onCopied?: (cmd: string) => void;
}

export interface ConnectCopyHandle {
  destroy(): void;
}

export function mountConnectCopy(opts: ConnectCopyOptions): ConnectCopyHandle {
  const copied = new Set<string>();
  let toastHost: HTMLElement | null = null;
  let hideTimer = 0;
  let fadeTimer = 0;

  function removeToast(): void {
    window.clearTimeout(hideTimer);
    window.clearTimeout(fadeTimer);
    toastHost?.remove();
    toastHost = null;
  }

  function showToast(cmd: string): void {
    removeToast();

    const host = document.createElement("div");
    host.id = CONNECT_TOAST_ID;
    host.setAttribute(MARKER_ATTR, "");

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = TOAST_CSS;

    const card = document.createElement("div");
    card.className = "pf-toast";
    card.setAttribute("role", "status");

    const title = document.createElement("div");
    title.className = "pf-title";
    title.textContent = opts.toastTitle;

    const sub = document.createElement("div");
    sub.className = "pf-sub";
    sub.textContent = opts.toastSub;

    const cmdEl = document.createElement("div");
    cmdEl.className = "pf-cmd";
    cmdEl.textContent = cmd;
    card.append(title, sub, cmdEl);
    shadow.append(style, card);
    document.body.appendChild(host);
    toastHost = host;
    requestAnimationFrame(() => card.classList.add("in"));
    hideTimer = window.setTimeout(() => {
      card.classList.remove("in");
      fadeTimer = window.setTimeout(() => removeToast(), 220);
    }, TOAST_HIDE_MS);
  }

  async function copyText(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    const ta = document.createElement("textarea");
    ta.setAttribute(MARKER_ATTR, "");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();

    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {}
    ta.remove();
    return ok;
  }

  let retryCmd: string | null = null;
  const onFocus = (): void => {
    if (!retryCmd) return;
    const cmd = retryCmd;
    retryCmd = null;
    void copyText(cmd).then((ok) => {
      if (ok) opts.onCopied?.(cmd);
    });
  };
  window.addEventListener("focus", onFocus);

  function check(): void {
    const cmd = extractConnectCommand(document);
    if (!cmd || copied.has(cmd)) return;
    copied.add(cmd);
    void copyText(cmd).then((ok) => {
      if (ok) opts.onCopied?.(cmd);
      else retryCmd = cmd;
    });
    showToast(cmd);
  }

  let rafHandle: number | null = null;
  const scheduleCheck = (): void => {
    if (rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      check();
    });
  };

  const observer = new MutationObserver(scheduleCheck);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  const intervalId = window.setInterval(check, POLL_MS);
  check();
  return {
    destroy(): void {
      observer.disconnect();
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
      removeToast();
    },
  };
}
