import { AUTOACCEPT_ATTR } from "../shared/injected-attrs";

export const HANDLED_ATTR = AUTOACCEPT_ATTR;
const ACCEPT_WORDS: readonly string[] = [
  "accept",
  "ready",
  "ready up",
  "accept match",
  "готов",
  "принять",
  "я готов",
  "akzeptieren",
  "annehmen",
  "bereit",
  "aceptar",
  "listo",
  "accepter",
  "prêt",
  "pret",
  "accetta",
  "pronto",
  "aceitar",
  "kabul",
  "hazır",
  "hazir",
  "gotowy",
  "akceptuj",
  "prihvati",
  "spreman",
  "hyväksy",
  "hyvaksy",
  "valmis",
  "redo",
  "godkänn",
  "godkann",
  "terima",
  "준비",
  "수락",
  "接受",
  "准备",
  "準備",
  "承認",
  "ยอมรับ",
];

const DECLINE_WORDS: readonly string[] = [
  "decline",
  "cancel",
  "leave",
  "reject",
  "dismiss",
  "skip",
  "close",
  "back",
  "отклонить",
  "отмена",
  "отменить",
  "покинуть",
  "выйти",
  "закрыть",
  "назад",
  "abbrechen",
  "ablehnen",
  "verlassen",
  "schließen",
  "schliessen",
  "zurück",
  "cancelar",
  "rechazar",
  "salir",
  "annuler",
  "refuser",
  "quitter",
  "fermer",
  "odrzuć",
  "odrzuc",
  "anuluj",
  "iptal",
  "reddet",
  "ayrıl",
  "ayril",
];

const NEGATIVE_CONTEXT =
  /(cookie|consent|gdpr|privacy|tracking|advertis|newsletter|subscrib|terms|agreement|eula|policy|политик|конфиденц|услови|соглашен|подписк|реклам|invit|приглаш|friend request|в друзья|заявк)/i;

function normalize(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function matchesAny(text: string, words: readonly string[]): boolean {
  return !!text && words.some((w) => text.includes(w));
}

export function isAcceptText(text: string | null | undefined): boolean {
  const label = normalize(text);
  if (!label || label.length > 40) return false;
  return matchesAny(label, ACCEPT_WORDS) && !isDeclineText(label);
}

export function isDeclineText(text: string | null | undefined): boolean {
  return matchesAny(normalize(text), DECLINE_WORDS);
}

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
  } catch {}
  return true;
}

function isDisabled(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return true;
  if (el.hasAttribute("disabled")) return true;
  if (el.getAttribute("aria-disabled") === "true") return true;
  return false;
}

export function queryAllDeep(root: ParentNode, selector: string): HTMLElement[] {
  const matches: HTMLElement[] = [];
  const roots: ParentNode[] = [root];
  // querySelectorAll stops at shadow boundaries. Search open roots breadth-first.
  for (let index = 0; index < roots.length && index < 2_000; index++) {
    const current = roots[index];
    matches.push(...current.querySelectorAll<HTMLElement>(selector));
    current.querySelectorAll<HTMLElement>("*").forEach((el) => {
      if (el.shadowRoot) roots.push(el.shadowRoot);
    });
  }
  return matches;
}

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
    } catch {}
    node = node.parentElement;
  }
  return null;
}

export interface ReadyCheck {
  container: HTMLElement;
  button: HTMLElement;
}

export function findReadyCheck(root: ParentNode = document): ReadyCheck | null {
  const candidates = queryAllDeep(root, 'button, [role="button"], a[role="button"]');
  for (const button of candidates) {
    if (!isVisible(button) || isDisabled(button)) continue;
    if (!isAcceptText(controlLabel(button))) continue;
    const container = modalAncestor(button);
    if (!container) continue;
    // Consent and invitation dialogs can use the same label as the match prompt.
    if (NEGATIVE_CONTEXT.test(normalize(container.textContent).slice(0, 800))) continue;
    return { container, button };
  }
  return null;
}

export function isHandled(container: Element): boolean {
  return container.hasAttribute(HANDLED_ATTR);
}

export function markHandled(container: Element): void {
  container.setAttribute(HANDLED_ATTR, "1");
}
