import { t } from "../../shared/i18n";
import { FONT_SANS } from "../../shared/fonts";

const HOST_ID = "prefire-autoaccept-prompt";
const CSS = `
:host { all: initial; }
.pf-card {
  position: fixed; top: 22px; inset-inline: 0; margin-inline: auto; z-index: 2147483647;
  width: min(420px, calc(100vw - 24px)); box-sizing: border-box;
  display: flex; align-items: center; gap: 13px;
  padding: 15px 17px;
  background: #1e1e1e;
  border: 1px solid rgba(241, 241, 241, 0.12);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .45);
  -webkit-font-smoothing: antialiased;
  font-family: ${FONT_SANS};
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
.pf-title { font-size: 15px; font-weight: 700; color: #fff; }
.pf-sub { font-size: 12px; color: #ccc; margin-top: 2px; }
.pf-cancel {
  all: unset; box-sizing: border-box; flex: 0 0 auto;
  padding: 8px 14px; border-radius: 4px; text-transform: uppercase; cursor: pointer;
  font-size: 13px; line-height: 16px; font-weight: 700; color: #fff;
  background: rgba(230, 57, 70, 0.22);
  border: 1px solid rgba(230, 57, 70, 0.55);
  transition: background .12s ease, border-color .12s ease;
}
@media (prefers-reduced-motion: reduce) { .pf-card, .pf-cancel { transition: none; } }
.pf-cancel:hover { background: rgba(230, 57, 70, 0.4); border-color: rgba(230, 57, 70, 0.85); }
.pf-cancel:focus-visible { outline: 2px solid #ffa161; outline-offset: 1px; }
.pf-bar { position: absolute; left: 0; bottom: 0; height: 2px; background: var(--pf-accent, #ff4b00); border-radius: 0 0 8px 8px; }
`;

const OK_SVG = `<svg class="pf-ico ok" viewBox="0 0 24 24" fill="none" stroke="#00d563" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`;
const NO_SVG = `<svg class="pf-ico no" viewBox="0 0 24 24" fill="none" stroke="#9a9a9a" stroke-width="2.6" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

export interface AcceptPromptOptions {
  seconds: number;
  onAccept: () => void;
  onCancel?: () => void;
}

export function getOverlayDocument(): Document | null {
  if (window === window.top) return document;
  try {
    const topDoc = window.top?.document ?? null;
    if (topDoc && topDoc.body) return topDoc;
  } catch {}
  return null;
}

export function showAcceptPrompt(opts: AcceptPromptOptions): {
  dismiss(): void;
} {
  const noop = { dismiss() {} };
  const doc = getOverlayDocument();
  // A delayed accept requires a visible way to cancel it in the top-level page.
  if (!doc || !doc.body) {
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
