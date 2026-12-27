import { findTeamChatInput, readValue, sendChatMessage } from "./chat-send";
import { parseOverviewMatchIdFromUrl } from "./room-detector";
import { normalizePickerMapKey, normalizePositionMapMessages } from "../../shared/picker-maps";
import { SETTINGS_STORAGE_KEY } from "../../shared/constants";
import { ensureContextAlive, type ExtensionSettings } from "../../shared/messaging";

export const POSITION_PICKER_ATTR = "data-prefire-position-picker";
export const POSITION_PICKER_ID = "prefire-position-picker";

export const PICKER_STATE_ATTR = "data-prefire-picker-state";

export type PickerState =
  | "off"
  | "unconfigured"
  | "waiting-map"
  | "no-message"
  | "settling"
  | "waiting-chat"
  | "sent";

export function setPickerState(state: PickerState | null): void {
  const root = document.documentElement;
  if (!root) return;
  if (state === null) root.removeAttribute(PICKER_STATE_ATTR);
  else root.setAttribute(PICKER_STATE_ATTR, state);
}

const CARD_SELECTOR = '[data-testid="matchPreference"]';
const VOTABLE_IMG_SELECTOR = '[src*="votables"]';
const MAP_NAME_SELECTOR = '[class*="middleSlot"]';

const VOTABLE_MARK = "votables";

const OWN_INJECTION_SELECTOR =
  "[data-prefire-position-picker],[data-prefire-inline],[data-prefire-replay-panel]";

const ART_SCAN_LIMIT = 60;

const SENT_STORAGE_KEY = "prefire.pickerSent.v1";
const SENT_LRU_MAX = 10;

const MESSAGE_SETTLE_MS = 1_500;

const SCAN_INTERVAL_MS = 3_000;

export function isVisible(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (node.hidden) return false;
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

export function hasVotableArt(card: HTMLElement): boolean {
  if (card.querySelector(VOTABLE_IMG_SELECTOR)) return true;
  const nodes = [card, ...Array.from(card.querySelectorAll<HTMLElement>("*"))];
  for (const node of nodes.slice(0, ART_SCAN_LIMIT)) {
    if ((node.style?.backgroundImage ?? "").includes(VOTABLE_MARK)) return true;
    if ((getComputedStyle(node).backgroundImage || "").includes(VOTABLE_MARK)) return true;
  }
  return false;
}

export function findPickedMap(root: ParentNode): string | null {
  const picked = new Set<string>();
  for (const card of Array.from(root.querySelectorAll<HTMLElement>(CARD_SELECTOR))) {
    if (card.closest(OWN_INJECTION_SELECTOR)) continue;
    if (!isVisible(card)) continue;
    if (!hasVotableArt(card)) continue;
    const name = card.querySelector(MAP_NAME_SELECTOR)?.textContent?.trim();
    const key = name ? normalizePickerMapKey(name) : null;
    if (!key) return null;
    picked.add(key);
  }
  return picked.size === 1 ? [...picked][0] : null;
}

async function readSentKeys(): Promise<string[]> {
  const keys: unknown = (await chrome.storage.local.get(SENT_STORAGE_KEY))[SENT_STORAGE_KEY];
  if (keys === undefined) return [];
  if (!Array.isArray(keys) || !keys.every((k) => typeof k === "string")) {
    throw new Error("Unreadable picker history");
  }
  return keys;
}

async function settingsAllow(map: string, message: string): Promise<boolean> {
  // Storage can change before this tab receives its change notification.
  const stored = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  const settings = stored[SETTINGS_STORAGE_KEY] as Partial<ExtensionSettings> | undefined;
  if (!settings) return false;
  const flags = [settings.extensionEnabled, settings.roomScoutEnabled, settings.positionPickerEnabled];
  return (
    flags.every((flag) => flag === undefined || flag === true) &&
    normalizePositionMapMessages(settings.positionMapMessages)[map] === message
  );
}

export interface PositionPickerOptions {
  matchId: string;
  messages: Record<string, string> | (() => Record<string, string>);
}

export interface PositionPickerHandle {
  destroy(): void;
}

export function mountPositionPicker(opts: PositionPickerOptions): PositionPickerHandle {
  let destroyed = false;
  let sending = false;
  let sent = false;
  let pageActive = true;
  const inRoom = () =>
    !destroyed &&
    pageActive &&
    parseOverviewMatchIdFromUrl(window.location.href) === opts.matchId &&
    ensureContextAlive();

  const readMessages = (): Record<string, string> =>
    typeof opts.messages === "function" ? opts.messages() : opts.messages;

  const setPendingState = (state: PickerState): void => {
    if (!destroyed && !sent) setPickerState(state);
  };

  const settled = new Map<string, { text: string; at: number }>();
  for (const [map, text] of Object.entries(readMessages())) {
    const trimmed = text.trim();
    if (trimmed) settled.set(map, { text: trimmed, at: 0 });
  }

  let settleTimer: number | null = null;

  const attempt = async (): Promise<void> => {
    if (sent || sending || !inRoom()) return;
    const messages = readMessages();

    if (Object.keys(messages).length === 0) {
      setPendingState("unconfigured");
      return;
    }
    const map = findPickedMap(document);
    if (!map) {
      setPendingState("waiting-map");
      return;
    }
    const message = messages[map]?.trim();
    if (!message) {
      setPendingState("no-message");
      return;
    }

    // Settings are saved as the user types. Wait for the text to settle before sending.
    const known = settled.get(map);
    if (known?.text !== message) {
      settled.set(map, { text: message, at: Date.now() });
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        void attempt();
      }, MESSAGE_SETTLE_MS);
      setPendingState("settling");
      return;
    }
    if (known.at !== 0 && Date.now() - known.at < MESSAGE_SETTLE_MS) {
      setPendingState("settling");
      return;
    }
    const input = findTeamChatInput(document);
    if (!input || readValue(input) !== "") {
      setPendingState("waiting-chat");
      return;
    }
    const key = `${opts.matchId}:${map}`;
    const isCurrent = () =>
      inRoom() &&
      readMessages()[map]?.trim() === message &&
      findPickedMap(document) === map &&
      findTeamChatInput(document) === input;
    const verifySettings = () => settingsAllow(map, message);

    sending = true;
    try {
      if (!navigator.locks?.request) {
        setPendingState("waiting-chat");
        return;
      }

      // All tabs share one history. Hold the lock until the send or rollback finishes.
      await navigator.locks.request(SENT_STORAGE_KEY, async () => {
        if (!isCurrent()) return;
        const keys = await readSentKeys();
        if (!isCurrent()) return;
        // A map change must not create another opportunity to send in this match.
        if (keys.some((old) => old.startsWith(opts.matchId + ":"))) {
          sent = true;
          setPickerState("sent");
          return;
        }
        if (readValue(input) !== "") {
          setPendingState("waiting-chat");
          return;
        }
        await chrome.storage.local.set({ [SENT_STORAGE_KEY]: [key, ...keys].slice(0, SENT_LRU_MAX) });
        let dispatched = false;
        try {
          if (await verifySettings()) {
            dispatched = await sendChatMessage(input, message, isCurrent, verifySettings);
          }
        } finally {
          if (!dispatched) {
            await chrome.storage.local.set({ [SENT_STORAGE_KEY]: keys });
            setPendingState("waiting-chat");
          }
        }
        if (dispatched) {
          sent = true;
          if (!destroyed) setPickerState("sent");
        }
      });
    } catch {
      setPendingState("waiting-chat");
    } finally {
      sending = false;
    }
  };

  const observer = new MutationObserver(() => void attempt());
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });
  const intervalId = window.setInterval(() => void attempt(), SCAN_INTERVAL_MS);

  const onVisibility = (): void => {
    if (!document.hidden) void attempt();
  };
  const onHide = () => {
    pageActive = false;
  };
  const onShow = () => {
    pageActive = true;
    void attempt();
  };
  window.addEventListener("pagehide", onHide);
  window.addEventListener("pageshow", onShow);
  document.addEventListener("visibilitychange", onVisibility);

  void attempt();

  return {
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearInterval(intervalId);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisibility);
      setPickerState(null);
    },
  };
}
