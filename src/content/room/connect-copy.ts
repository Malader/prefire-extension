/**
 * Auto-copying the game server's connect command out of the match room's DOM.
 *
 * The FACEIT Data API does not expose the game server connection, so the live
 * room DOM is the only source. The exact markup is undocumented and changes, so
 * the search is a deliberately broad best-effort in descending order of
 * reliability: steam:// anchors → ready-made "connect ip:port" text → a bare
 * ip:port in an input, code or textarea element.
 *
 * There is no i18n here (all strings arrive as parameters) and no chrome.* API
 * use: the module touches only the DOM and the clipboard, which keeps
 * extractConnectCommand pure and testable.
 */

/** The extension's own injected nodes. Their content is never treated as page
 *  data. */
const OWN_UI_SELECTOR =
  "[data-prefire-connect-copy],[data-prefire-inline],[data-prefire-replay-panel]";

/**
 * User-authored content: room chat, nicknames, team and premade names. What
 * players type is NEVER a source for the command. Otherwise someone who posts
 * "connect 1.2.3.4:27015" in chat, or names their premade that, would push
 * their own server into the clipboard of everyone with auto-copy enabled,
 * clipboard poisoning. The command is only ever read from the room's own UI.
 *
 * This is a DENYLIST, and denylists fail open by nature: if FACEIT renames its
 * chat container the protection silently stops working while auto-copy keeps
 * running, since it is on by default. The list is therefore deliberately wider
 * than a single "Chat" match, ANY class on the path to the text is enough.
 * `Nickname__*` is confirmed against a real DOM capture
 * (tests/fixtures/faceit-room.html); the rest follow the same FACEIT
 * styled-components conventions.
 */
const UNTRUSTED_CONTEXT_SELECTOR =
  '[class*="Chat"],[class*="Message"],[class*="Nickname"],[class*="TeamName"],' +
  '[class*="FactionName"],[class*="Premade"],[class*="Party"],[class*="Comment"],' +
  '[role="log"],[role="textbox"],[contenteditable="true"]';

function inUntrustedContext(el: Element): boolean {
  return (
    el.closest(OWN_UI_SELECTOR) !== null ||
    el.closest(UNTRUSTED_CONTEXT_SELECTOR) !== null
  );
}

const MARKER_ATTR = "data-prefire-connect-copy";

export const CONNECT_TOAST_ID = "prefire-connect-toast";

/** Safety-net poll: not every change is visible to the observer, an input's
 *  value being the obvious example. */
const POLL_MS = 2000;

const TOAST_HIDE_MS = 4000;

/**
 * A ready-made console command inside arbitrary text. The password character
 * set is deliberately STRICT: `\S+` would allow a `;` through, which would let
 * arbitrary console commands be appended after the password and land in the
 * victim's CS2 console.
 */
const PASSWORD_CHARSET = "[A-Za-z0-9_.\\-]{1,63}";
const CONNECT_RE = new RegExp(
  `\\bconnect\\s+((?:\\d{1,3}\\.){3}\\d{1,3}:\\d{2,5})(?:\\s*;\\s*password\\s+(${PASSWORD_CHARSET}))?`,
  "i",
);

/** steam://connect/IP:PORT[/PASSWORD], after URL-decoding. */
const STEAM_CONNECT_RE = new RegExp(
  `^steam:\\/\\/connect\\/((?:\\d{1,3}\\.){3}\\d{1,3}):(\\d{2,5})(?:\\/(${PASSWORD_CHARSET}))?`,
  "i",
);

/** A bare IP:PORT that is the entire content of a field. */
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

/** The normalised command from free text, or null when there is no valid IP. */
function matchConnectText(text: string): string | null {
  const m = CONNECT_RE.exec(text);
  if (!m) return null;
  const [ip, port] = m[1].split(":");
  if (!isValidHostPort(ip, port)) return null;
  return buildCommand(m[1], m[2]);
}

/**
 * Find a ready-made command in a tree's text. Each element is matched against
 * its OWN text nodes rather than textContent: otherwise the command would
 * already "match" on body, and an invalid nested candidate could mask a valid
 * sibling. TreeWalker is deliberately not used, as happy-dom does not support
 * it.
 */
function findCommandInTree(root: ParentNode): string | null {
  const visit = (el: Element): string | null => {
    if (el.matches(OWN_UI_SELECTOR) || el.matches(UNTRUSTED_CONTEXT_SELECTOR)) return null;
    const tag = el.tagName;
    // Non-content tags: a "connect ..." string inside a script is not room data.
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

/**
 * Extract the console connect command from the room's DOM. A pure function.
 * Returns `connect IP:PORT[; password X]` or null. Content inside the
 * extension's own injected nodes (the toast, inline strips, the replay panel)
 * is ignored, so the toast it shows cannot itself become a "source" for the
 * command.
 */
export function extractConnectCommand(root: ParentNode): string | null {
  if (root instanceof Element && inUntrustedContext(root)) return null;

  // a) steam:// anchors, the most reliable source: the whole address is in href.
  for (const a of root.querySelectorAll("a[href^='steam://']")) {
    if (inUntrustedContext(a)) continue;
    const raw = a.getAttribute("href") ?? "";
    let href = raw;
    try {
      href = decodeURIComponent(raw);
    } catch {
      /* broken percent-sequences: fall back to the raw string */
    }
    const sm = STEAM_CONNECT_RE.exec(href);
    if (sm) {
      if (isValidHostPort(sm[1], sm[2])) return buildCommand(`${sm[1]}:${sm[2]}`, sm[3]);
      continue;
    }
    // steam://rungame/730/.../+connect IP:PORT, the command is in the URL tail.
    const cmd = matchConnectText(href);
    if (cmd) return cmd;
  }

  // b) a ready-made command in the room's own text.
  const textCmd = findCommandInTree(root);
  if (textCmd) return textCmd;

  // c) a bare IP:PORT in a copy field.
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
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  opacity: 0;
  transition: opacity .2s ease, transform .2s ease;
}
.pf-toast.in { opacity: 1; transform: translate(-50%, 0); }
.pf-title { font-size: 14.5px; font-weight: 700; color: #fff; }
.pf-sub { font-size: 12px; color: #b5b5b5; margin-top: 2px; }
.pf-cmd {
  margin-top: 9px; padding: 7px 10px;
  font-family: Consolas, "SF Mono", Menlo, monospace;
  font-size: 12.5px; color: #ffa161;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  user-select: all; word-break: break-all;
}
`;

export interface ConnectCopyOptions {
  /** Toast title, shown bold. Strings arrive from outside; this module has no
   *  i18n of its own. */
  toastTitle: string;
  /** Toast subtitle. */
  toastSub: string;
  /** Called after each attempt to copy a newly seen command. */
  onCopied?: (cmd: string) => void;
}

export interface ConnectCopyHandle {
  destroy(): void;
}

/**
 * Watch the room's DOM and, once per unique command, copy it to the clipboard
 * and show a toast. Uses a MutationObserver plus a two-second safety poll. Each
 * pass takes the FIRST command it finds; a new unique command is picked up once
 * the previous one leaves the DOM, for example when the server changes.
 */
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
    // The marker is mandatory: without it extractConnectCommand would pick up
    // the extension's own toast.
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
    // textContent, not innerHTML: the password comes from the page.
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
    } catch {
      /* the clipboard API refuses to write without document focus, fall back */
    }
    const ta = document.createElement("textarea");
    // Same marker: the temporary textarea holding the command must not become
    // a "source" itself.
    ta.setAttribute(MARKER_ATTR, "");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      /* best-effort: the toast still shows the command for manual copying */
    }
    ta.remove();
    return ok;
  }

  // The server is usually ready once the player is ALREADY in the CS2 client,
  // so the tab is unfocused and the clipboard API refuses to write. The command
  // is then copied when focus comes back.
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

  // Mutations are coalesced into one scan per frame. Walking the whole document
  // on EVERY mutation batch is far too expensive, since a live room mutates
  // constantly.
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
