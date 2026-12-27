import { notifRows, notifScrollContainer, NOTIF_TRAY_SELECTOR } from "./notification-selectors";

export const NOTIF_STATE_ATTR = "data-prefire-notif-state";

type ScanState = "idle" | "no-tray" | "no-list" | "no-rows" | `rows:${number}`;

export type NotifDataState = "" | "anon" | "loading" | "ready" | "feed-error";
let scanState: ScanState = "idle";
let dataState: NotifDataState = "";

function publishState(): void {
  const root = document.documentElement;
  if (!root) return;
  root.setAttribute(NOTIF_STATE_ATTR, dataState ? `${scanState}/${dataState}` : scanState);
}

function setScanState(next: ScanState): void {
  if (next === scanState) return;
  scanState = next;
  publishState();
}

export function setNotifDataState(next: NotifDataState): void {
  if (next === dataState) return;
  dataState = next;
  publishState();
}

export interface NotifWatcher {
  destroy(): void;
}
const COALESCE_MS = 120;
const HEAL_MS = 2000;

export function startNotifWatcher(onScan: (rows: HTMLElement[]) => void): NotifWatcher {
  let destroyed = false;
  let timer = 0;
  const scan = (): void => {
    if (destroyed) return;
    const scroll = notifScrollContainer();
    if (!scroll) {
      setScanState(document.querySelector(NOTIF_TRAY_SELECTOR) ? "no-list" : "no-tray");
      return;
    }
    const rows = notifRows(scroll);
    if (rows.length === 0) {
      setScanState("no-rows");
      return;
    }
    setScanState(`rows:${rows.length}`);
    onScan(rows);
  };

  const schedule = (): void => {
    if (destroyed || timer !== 0) return;
    timer = window.setTimeout(() => {
      timer = 0;
      scan();
    }, COALESCE_MS);
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });

  const healTimer = window.setInterval(schedule, HEAL_MS);
  const onVisibility = (): void => {
    if (!document.hidden) schedule();
  };
  document.addEventListener("visibilitychange", onVisibility);
  publishState();
  scan();
  return {
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearInterval(healTimer);
      if (timer !== 0) {
        window.clearTimeout(timer);
        timer = 0;
      }
      document.removeEventListener("visibilitychange", onVisibility);
      scanState = "idle";
      dataState = "";
      document.documentElement?.removeAttribute(NOTIF_STATE_ATTR);
    },
  };
}
