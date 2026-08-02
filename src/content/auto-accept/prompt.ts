/**
 * The "match found, accepting in N..." grace popup. When a match is found the
 * extension does not click immediately: it shows this popup with a countdown
 * and a Cancel button, so the user has a few seconds to back out. If the
 * countdown finishes the match is accepted; if the user cancels, it is not.
 *
 * CRITICAL: the popup is rendered in the TOP-LEVEL document, not the local one.
 * FACEIT renders the match-ready inside a same-origin iframe, and because this
 * script runs in all frames it would otherwise draw the popup inside that
 * hidden iframe, where the user would never see it and could not cancel. It is
 * always drawn into `window.top.document` so it appears on the real page.
 *
 * FAIL-SAFE: if a visible top document cannot be reached, the match is NOT
 * accepted. Skipping an auto-accept is better than accepting one the user had
 * no way to cancel.
 *
 * Lives in its own Shadow DOM so faceit.com styles cannot reach it.
 */

import { t } from "../../shared/i18n";

const HOST_ID = "prefire-autoaccept-prompt";

const CSS = `
:host { all: initial; }
.pf-card {
  position: fixed; top: 22px; left: 50%; margin-left: -210px; z-index: 2147483647;
  width: 420px; box-sizing: border-box;
  display: flex; align-items: center; gap: 13px;
  padding: 15px 17px;
  background: #0d0d11;
  border: 1px solid rgba(255, 90, 31, 0.65);
  border-radius: 13px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 14px 40px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 90, 31, 0.15);
  -webkit-font-smoothing: antialiased;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  opacity: 0; transform: translateY(-10px);
  transition: opacity .2s ease, transform .2s ease, border-color .2s ease;
}
.pf-card.in { opacity: 1; transform: translateY(0); }
.pf-ring {
  position: relative; width: 38px; height: 38px; flex: 0 0 auto;
  display: flex; align-items: center; justify-content: center;
  border-radius: 999px; border: 2px solid rgba(255, 90, 31, 0.25);
}
.pf-ring.done { border-color: #00d563; }
.pf-ring.cancelled { border-color: #6a6a6a; }
.pf-num { font-size: 16px; font-weight: 700; color: #ff6a1f; font-variant-numeric: tabular-nums; }
.pf-ring.done .pf-num, .pf-ring.cancelled .pf-num { font-size: 0; }
.pf-ico { width: 18px; height: 18px; display: none; }
.pf-ring.done .pf-ico.ok, .pf-ring.cancelled .pf-ico.no { display: block; }
.pf-body { flex: 1 1 auto; min-width: 0; }
.pf-title { font-size: 15px; font-weight: 600; color: #fff; }
.pf-sub { font-size: 12px; color: #b5b5b5; margin-top: 2px; }
.pf-cancel {
  all: unset; box-sizing: border-box; flex: 0 0 auto;
  padding: 10px 18px; border-radius: 9px; cursor: pointer;
  font-size: 13.5px; font-weight: 700; color: #fff;
  background: rgba(230, 57, 70, 0.22);
  border: 1px solid rgba(230, 57, 70, 0.55);
  transition: background .12s ease, border-color .12s ease;
}
.pf-cancel:hover { background: rgba(230, 57, 70, 0.4); border-color: rgba(230, 57, 70, 0.85); }
.pf-cancel:focus-visible { outline: 2px solid #ffa161; outline-offset: 1px; }
.pf-bar { position: absolute; left: 0; bottom: 0; height: 2px; background: #ff5a1f; border-radius: 0 0 12px 12px; }
`;

const OK_SVG = `<svg class="pf-ico ok" viewBox="0 0 24 24" fill="none" stroke="#00d563" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;
const NO_SVG = `<svg class="pf-ico no" viewBox="0 0 24 24" fill="none" stroke="#9a9a9a" stroke-width="2.6" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

export interface AcceptPromptOptions {
  /** Grace seconds before auto-accepting. */
  seconds: number;
  /** Called when the countdown finishes (accept the match). */
  onAccept: () => void;
  /** Called when the user cancels before the countdown finishes. */
  onCancel?: () => void;
}

/**
 * The document the popup must render into to be visible to the user: the
 * top-level page. All our frames are same-origin www.faceit.com, so this is
 * reachable. Returns null only if the top document is genuinely inaccessible
 * (cross-origin), in which case we must NOT accept (no visible cancel UI).
 */
export function getOverlayDocument(): Document | null {
  if (window === window.top) return document;
  try {
    const topDoc = window.top?.document ?? null;
    if (topDoc && topDoc.body) return topDoc;
  } catch {
    /* cross-origin top, cannot show a visible popup */
  }
  return null;
}

/**
 * Show the grace popup. Returns a handle to force-dismiss it. Replaces any
 * popup already on screen. If no visible top document is reachable, returns
 * without accepting (fail-safe).
 */
export function showAcceptPrompt(opts: AcceptPromptOptions): { dismiss(): void } {
  const noop = { dismiss() {} };

  const doc = getOverlayDocument();
  if (!doc || !doc.body) {
    // Cannot show a cancel window → do NOT auto-accept. Safer to skip.
    console.warn("[Prefire auto-accept] no visible top document — skipping accept (fail-safe)");
    return noop;
  }

  doc.getElementById(HOST_ID)?.remove();

  const host = doc.createElement("div");
  host.id = HOST_ID;
  doc.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });

  const style = doc.createElement("style");
  style.textContent = CSS;

  const card = doc.createElement("div");
  card.className = "pf-card";
  card.setAttribute("role", "alertdialog");
  card.setAttribute("aria-label", t("autoAccept.ariaLabel"));
  card.innerHTML = `
    <div class="pf-ring"><span class="pf-num"></span>${OK_SVG}${NO_SVG}</div>
    <div class="pf-body">
      <div class="pf-title">${t("autoAccept.matchFound")}</div>
      <div class="pf-sub"></div>
    </div>
    <button type="button" class="pf-cancel">${t("autoAccept.cancel")}</button>
    <div class="pf-bar"></div>
  `;
  shadow.append(style, card);

  const ring = card.querySelector<HTMLElement>(".pf-ring")!;
  const numEl = card.querySelector<HTMLElement>(".pf-num")!;
  const subEl = card.querySelector<HTMLElement>(".pf-sub")!;
  const cancelBtn = card.querySelector<HTMLButtonElement>(".pf-cancel")!;
  const bar = card.querySelector<HTMLElement>(".pf-bar")!;

  const total = Math.max(1, Math.round(opts.seconds));
  let remaining = total;
  let finished = false;
  let intervalId = 0;

  function render(): void {
    numEl.textContent = String(remaining);
    subEl.textContent = t("autoAccept.acceptingIn", { n: remaining });
    bar.style.width = `${(remaining / total) * 100}%`;
  }
  render();
  requestAnimationFrame(() => card.classList.add("in"));

  function remove(delay: number): void {
    window.setTimeout(() => {
      card.classList.remove("in");
      window.setTimeout(() => host.remove(), 220);
    }, delay);
  }

  function finish(accepted: boolean): void {
    if (finished) return;
    finished = true;
    window.clearInterval(intervalId);
    bar.style.width = "0%";
    cancelBtn.style.display = "none";
    ring.classList.add(accepted ? "done" : "cancelled");
    card.querySelector<HTMLElement>(".pf-title")!.textContent = accepted
      ? t("autoAccept.accepted")
      : t("autoAccept.cancelled");
    subEl.textContent = accepted ? t("autoAccept.automatic") : t("autoAccept.notAccepted");
    if (accepted) opts.onAccept();
    else opts.onCancel?.();
    remove(1900);
  }

  cancelBtn.addEventListener("click", () => finish(false));

  intervalId = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) finish(true);
    else render();
  }, 1000);

  return {
    dismiss(): void {
      window.clearInterval(intervalId);
      host.remove();
    },
  };
}
