/**
 * Detection of FACEIT's "match ready" popup, class-independent on purpose.
 *
 * History: FACEIT migrated its web app to a new Next.js frontend ("web-next"),
 * dropping the old styled-components markup (`FuseModalPortal`,
 * `MatchCheckInModal`, `CircleCountdown`). Selecting on those class names broke
 * auto-accept completely. So we rely on NO FACEIT-specific class: we find the
 * affirmative button by its visible label ("Ready"/"Accept"/"Готов"/"Принять"…),
 * confirm it sits inside a modal/overlay, and refuse cookie/consent/terms
 * dialogs. This survives redesigns and localisation.
 *
 * Pure module: no timers, no clicking, no chrome APIs. The watcher drives it.
 */

import { AUTOACCEPT_ATTR } from "../shared/injected-attrs";

/** Stamp put on a ready-check container once we accept it (click exactly once). */
export const HANDLED_ATTR = AUTOACCEPT_ATTR;

/** Affirmative labels (lowercased). */
const ACCEPT_WORDS: readonly string[] = [
  "accept", "ready", "ready up", "accept match",
  "готов", "принять", "я готов",
  "akzeptieren", "annehmen", "bereit",
  "aceptar", "listo", "accepter", "prêt", "pret",
  "accetta", "pronto", "aceitar",
  "kabul", "hazır", "hazir", "gotowy", "akceptuj",
  "prihvati", "spreman", "hyväksy", "hyvaksy", "valmis",
  "redo", "godkänn", "godkann", "terima",
  "준비", "수락", "接受", "准备", "準備", "承認", "ยอมรับ",
];

/** Decline / cancel / leave, never click these. */
const DECLINE_WORDS: readonly string[] = [
  "decline", "cancel", "leave", "reject", "dismiss", "skip", "close", "back",
  "отклонить", "отмена", "отменить", "покинуть", "выйти", "закрыть", "назад",
  "abbrechen", "ablehnen", "verlassen", "schließen", "schliessen", "zurück",
  "cancelar", "rechazar", "salir", "annuler", "refuser", "quitter", "fermer",
  "odrzuć", "odrzuc", "anuluj", "iptal", "reddet", "ayrıl", "ayril",
];

/** A modal that means "this is NOT a match ready-check", never auto-click.
 *  Besides cookie and terms dialogs this covers social popups that also have an
 *  affirmative button: party and group invitations, and friend requests.
 *  Auto-clicking those would accept invitations on the user's behalf without
 *  them ever seeing it. */
const NEGATIVE_CONTEXT =
  /(cookie|consent|gdpr|privacy|tracking|advertis|newsletter|subscrib|terms|agreement|eula|policy|политик|конфиденц|услови|соглашен|подписк|реклам|invit|приглаш|friend request|в друзья|заявк)/i;

function normalize(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function matchesAny(text: string, words: readonly string[]): boolean {
  return !!text && words.some((w) => text.includes(w));
}

/** True when `text` reads as an affirmative ("accept"/"ready") label. */
export function isAcceptText(text: string | null | undefined): boolean {
  const t = normalize(text);
  if (!t || t.length > 40) return false; // labels are short; avoid paragraphs
  return matchesAny(t, ACCEPT_WORDS) && !matchesAny(t, DECLINE_WORDS);
}

/** True when `text` reads as a decline/cancel/leave label. */
export function isDeclineText(text: string | null | undefined): boolean {
  return matchesAny(normalize(text), DECLINE_WORDS);
}

/** Visible label of a control: text + aria-label + title + value. */
function controlLabel(el: Element): string {
  const aria = el.getAttribute("aria-label") ?? "";
  const title = el.getAttribute("title") ?? "";
  const value = (el as HTMLInputElement).value ?? "";
  return `${el.textContent ?? ""} ${aria} ${title} ${value}`;
}

function isVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  const style = el.style;
  if (style && (style.display === "none" || style.visibility === "hidden")) return false;
  try {
    const cs = el.ownerDocument?.defaultView?.getComputedStyle(el);
    if (cs && (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0")) {
      return false;
    }
  } catch {
    /* getComputedStyle unavailable, treat as visible */
  }
  return true;
}

function isDisabled(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return true;
  if (el.hasAttribute("disabled")) return true;
  if (el.getAttribute("aria-disabled") === "true") return true;
  return false;
}

/**
 * Query `selector` across the light DOM AND any open shadow roots beneath
 * `root`. FACEIT is light-DOM React today, but piercing shadow roots is cheap
 * insurance. Bounded so it can't run away on a pathological tree.
 */
export function queryAllDeep(root: ParentNode, selector: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  const queue: ParentNode[] = [root];
  let guard = 0;
  while (queue.length && guard++ < 2000) {
    const node = queue.shift()!;
    out.push(...node.querySelectorAll<HTMLElement>(selector));
    node.querySelectorAll<HTMLElement>("*").forEach((el) => {
      if (el.shadowRoot) queue.push(el.shadowRoot);
    });
  }
  return out;
}

/**
 * Nearest ancestor (including `el`) that looks like a modal / overlay / dialog.
 * Returns null when the element isn't inside any overlay, a real ready-check
 * always is, and this filters out stray buttons in normal page chrome.
 */
export function modalAncestor(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el;
  let depth = 0;
  while (node && depth++ < 30) {
    const role = node.getAttribute?.("role");
    if (role === "dialog" || role === "alertdialog") return node;
    if (node.getAttribute?.("aria-modal") === "true") return node;
    const cls = (node.className?.toString?.() ?? "").toLowerCase();
    if (/(modal|dialog|popup|overlay|portal|backdrop|lightbox)/.test(cls)) return node;
    try {
      const cs = node.ownerDocument?.defaultView?.getComputedStyle(node);
      if (cs) {
        if (cs.position === "fixed") return node;
        if (cs.position === "absolute" && parseInt(cs.zIndex || "0", 10) >= 100) return node;
      }
    } catch {
      /* ignore */
    }
    node = node.parentElement;
  }
  return null;
}

export interface ReadyCheck {
  /** The modal/overlay we stamp so we click once. */
  container: HTMLElement;
  /** The button to click to accept. */
  button: HTMLElement;
}

/**
 * Find FACEIT's match ready-check on the page, or null. Scan visible, enabled
 * affirmative buttons; accept the first one that sits inside a modal/overlay
 * which is NOT a cookie/consent/terms dialog.
 */
export function findReadyCheck(root: ParentNode = document): ReadyCheck | null {
  const candidates = queryAllDeep(root, 'button, [role="button"], a[role="button"]');
  for (const button of candidates) {
    if (!isVisible(button) || isDisabled(button)) continue;
    if (!isAcceptText(controlLabel(button))) continue;
    const container = modalAncestor(button);
    if (!container) continue; // a real ready-check is always inside an overlay
    if (NEGATIVE_CONTEXT.test(normalize(container.textContent).slice(0, 800))) continue;
    return { container, button };
  }
  return null;
}

/** Has this ready-check already been accepted by us? */
export function isHandled(container: Element): boolean {
  return container.hasAttribute(HANDLED_ATTR);
}

/** Stamp the container so we don't click it again. Call BEFORE clicking. */
export function markHandled(container: Element): void {
  container.setAttribute(HANDLED_ATTR, "1");
}
