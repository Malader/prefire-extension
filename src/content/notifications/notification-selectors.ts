export const NOTIF_TRAY_SELECTOR = '[data-dialog-type="TRAY"], [role="dialog"][data-open]';
export const NOTIF_LIST_SELECTOR = '[class*="styles__NotificationsContainer-sc"]';
export const NOTIF_SCROLL_SELECTOR = '[class*="styles__NotificationsScrollableArea-sc"]';
export const NOTIF_ROW_SELECTOR = '[class*="styles__NotificationContainer-sc"]';
export const NOTIF_BODY_SELECTOR = '[class*="styles__Body-sc"]';
export const NOTIF_SUBTITLE_SELECTOR = '[class*="styles__Subtitle-sc"]';
export const NOTIF_TIME_SELECTOR = '[class*="TimeText"]';
const PLAYER_HREF_RE = /\/players\/([^/?#]+)/;

function findNotifications(root: ParentNode): {
  tray: HTMLElement;
  list: HTMLElement;
} | null {
  for (const tray of Array.from(root.querySelectorAll<HTMLElement>(NOTIF_TRAY_SELECTOR))) {
    if (tray.getAttribute("data-dialog-type") === "TRAY") {
      const list = tray.querySelector<HTMLElement>(NOTIF_LIST_SELECTOR);
      if (list) return { tray, list };
      continue;
    }
    const header = tray.querySelector("header");
    if (header?.parentElement !== tray || !header.querySelector('button[class*="_markRead"]')) continue;
    const list = tray.querySelector<HTMLElement>('[role="region"][aria-label]');
    if (list?.parentElement === tray && list.querySelector(NOTIF_ROW_SELECTOR)) return { tray, list };
  }
  return null;
}

export function notifTray(root: ParentNode = document): HTMLElement | null {
  return findNotifications(root)?.tray ?? null;
}

export function notifScrollContainer(root: ParentNode = document): HTMLElement | null {
  const list = findNotifications(root)?.list;
  if (!list) return null;
  return list.querySelector<HTMLElement>(NOTIF_SCROLL_SELECTOR) ?? list;
}

export function notifRows(scroll: ParentNode): HTMLElement[] {
  return Array.from(scroll.querySelectorAll<HTMLElement>(NOTIF_ROW_SELECTOR));
}

export function notifRowLink(row: HTMLElement): HTMLAnchorElement | null {
  return row.closest<HTMLAnchorElement>("a[href]");
}

export function notifRowNickname(row: HTMLElement): string {
  const href = notifRowLink(row)?.getAttribute("href") ?? "";
  const raw = PLAYER_HREF_RE.exec(href)?.[1] ?? "";
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function flatten(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function notifRowText(row: HTMLElement): string {
  const body = row.querySelector<HTMLElement>(NOTIF_BODY_SELECTOR);
  if (!body) return flatten(row.textContent ?? "");
  const parts: string[] = [];
  for (const node of Array.from(body.childNodes)) {
    const el = node.nodeType === 1 ? (node as Element) : null;
    if (el?.matches(NOTIF_SUBTITLE_SELECTOR)) continue;
    parts.push(node.textContent ?? "");
  }
  return flatten(parts.join(" "));
}

export function notifRowTimeLabel(row: HTMLElement): string {
  const el = row.querySelector<HTMLElement>(NOTIF_TIME_SELECTOR);
  return flatten(el?.textContent ?? "");
}

export function notifRowAnchorSlot(row: HTMLElement): HTMLElement {
  return (
    row.querySelector<HTMLElement>(NOTIF_SUBTITLE_SELECTOR) ??
    row.querySelector<HTMLElement>(NOTIF_BODY_SELECTOR) ??
    row
  );
}
