// Quick position picker: when the veto ends and the card of the CHOSEN map
// appears in the room, the message saved for that map is sent to the TEAM chat
// automatically, once per match. There is no panel of its own, only detection
// and sending.
//
// Detection: a `[data-testid="matchPreference"]` card with a `[src*="votables"]`
// image inside a visible `[class*="Ready__Container"]`; the map name is the
// text of `[class*="middleSlot"]`, canonicalised through the aliases in
// picker-maps. Exactly ONE visible map means the map has been chosen; several
// (the veto is still running) or none means nothing is sent.
//
// Sending goes through findTeamChatInput (exactly two chat sections, the
// expanded one being the team chat) and sendChatMessage. A failure is NOT
// recorded in the guard, so the observer's next pass tries again.

import { findTeamChatInput, sendChatMessage } from "./chat-send";
import { parseMatchIdFromUrl } from "./room-detector";
import { normalizePickerMapKey } from "../../shared/picker-maps";

/** Historical data marker, kept in the registry (see injected-attrs). */
export const POSITION_PICKER_ATTR = "data-prefire-position-picker";
export const POSITION_PICKER_ID = "prefire-position-picker";

const READY_SELECTOR = '[class*="Ready__Container"]';
const CARD_SELECTOR = '[data-testid="matchPreference"]';
const VOTABLE_IMG_SELECTOR = '[src*="votables"]';
const MAP_NAME_SELECTOR = '[class*="middleSlot"]';

/** The once-per-match guard: an LRU of recent sends keyed by match, map and
 *  message, with no TTL, so changing the message sends it again. */
const SENT_STORAGE_KEY = "prefire.pickerSent.v1";
const SENT_LRU_MAX = 10;

const SCAN_INTERVAL_MS = 3000;

/** "Not explicitly hidden": display and visibility only, with no layout checks,
 *  since happy-dom does not lay out (repo convention, see chat-send). */
function isVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

/**
 * The canonical className of the chosen map, once a choice has actually been
 * made: the maps of the votable cards are collected across every visible ready
 * container, and exactly one distinct name means the map is chosen. A card with
 * an empty or UNRECOGNISED name is an ambiguity and yields null, "one
 * recognised name" while a second card is visible does not mean "chosen", since
 * the veto may still be running.
 */
export function findPickedMap(root: ParentNode): string | null {
  const picked = new Set<string>();
  for (const ready of Array.from(root.querySelectorAll<HTMLElement>(READY_SELECTOR))) {
    if (!isVisible(ready)) continue;
    for (const card of Array.from(ready.querySelectorAll<HTMLElement>(CARD_SELECTOR))) {
      if (!card.querySelector(VOTABLE_IMG_SELECTOR)) continue;
      const name = card.querySelector(MAP_NAME_SELECTOR)?.textContent?.trim();
      const key = name ? normalizePickerMapKey(name) : null;
      if (!key) return null;
      picked.add(key);
    }
  }
  return picked.size === 1 ? [...picked][0] : null;
}

async function readSentKeys(): Promise<string[]> {
  try {
    const got = await chrome.storage.local.get(SENT_STORAGE_KEY);
    const v = (got as Record<string, unknown>)?.[SENT_STORAGE_KEY];
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : [];
  } catch {
    return [];
  }
}

async function rememberSentKey(key: string): Promise<void> {
  try {
    const keys = [key, ...(await readSentKeys()).filter((k) => k !== key)].slice(
      0,
      SENT_LRU_MAX,
    );
    await chrome.storage.local.set({ [SENT_STORAGE_KEY]: keys });
  } catch {
    /* with no storage guard this lives in page memory only */
  }
}

/** Withdraw the claim when the send did not happen (see attempt). */
async function forgetSentKey(key: string): Promise<void> {
  try {
    const keys = (await readSentKeys()).filter((k) => k !== key);
    await chrome.storage.local.set({ [SENT_STORAGE_KEY]: keys });
  } catch {
    /* no storage means no claim to withdraw */
  }
}

/** The text currently in the chat field (textarea or contenteditable). */
function composerText(input: HTMLElement): string {
  return (
    input instanceof HTMLTextAreaElement || input.tagName === "TEXTAREA"
      ? (input as HTMLTextAreaElement).value
      : (input.textContent ?? "")
  ).trim();
}

export interface PositionPickerOptions {
  matchId: string;
  /** Canonical map className → message (see picker-maps). */
  messages: Record<string, string>;
}

export interface PositionPickerHandle {
  destroy(): void;
}

/**
 * The auto-send observer. Mount it on a room overview; the caller (room/index)
 * tears it down on navigation.
 */
export function mountPositionPicker(opts: PositionPickerOptions): PositionPickerHandle {
  let destroyed = false;
  let rafHandle: number | null = null;
  const inFlight = new Set<string>();
  /** Successes from this mount, so storage is not re-read on every tick. */
  const sentLocal = new Set<string>();

  const attempt = async (): Promise<void> => {
    if (destroyed) return;
    // The page must not belong to a DIFFERENT room. A room-to-room navigation
    // can call attempt() before teardown runs, which would send the callout
    // into the neighbouring match's chat. An unrecognised URL does not block;
    // only a match id that is definitely someone else's does.
    const urlMatchId = parseMatchIdFromUrl(window.location.href);
    if (urlMatchId !== null && urlMatchId !== opts.matchId) return;
    const map = findPickedMap(document);
    if (!map) return;
    const message = opts.messages[map]?.trim();
    if (!message) return;
    const key = `${opts.matchId}:${map}:${message}`;
    if (sentLocal.has(key) || inFlight.has(key)) return;
    inFlight.add(key);
    try {
      if ((await readSentKeys()).includes(key)) {
        sentLocal.add(key);
        return;
      }
      if (destroyed) return;
      const input = findTeamChatInput(document);
      // Chat not found or collapsed: the guard is NOT recorded, so the
      // observer's next pass tries again.
      if (!input) return;
      // Something is already typed in the field, which is the player's own
      // draft. Overwriting it, and then sending a callout in its place, is not
      // acceptable: wait until the field is free and try again next pass.
      if (composerText(input) !== "") return;

      // The key is written BEFORE sending: otherwise two tabs open on the same
      // room would both pass the guard in the window between reading and
      // writing, and send the callout twice. A failed send withdraws the claim.
      await rememberSentKey(key);
      if (destroyed || !sendChatMessage(input, message)) {
        await forgetSentKey(key);
        return;
      }
      sentLocal.add(key);
      console.info(`[Prefire picker] sent "${message}" for ${map}`);
    } finally {
      inFlight.delete(key);
    }
  };

  const scheduleCheck = (): void => {
    if (destroyed || rafHandle !== null) return;
    rafHandle = window.requestAnimationFrame(() => {
      rafHandle = null;
      void attempt();
    });
  };
  const observer = new MutationObserver(scheduleCheck);
  observer.observe(document.body ?? document.documentElement, {
    childList: true,
    subtree: true,
  });
  const intervalId = window.setInterval(() => void attempt(), SCAN_INTERVAL_MS);
  void attempt();

  return {
    destroy(): void {
      destroyed = true;
      observer.disconnect();
      window.clearInterval(intervalId);
      if (rafHandle !== null) window.cancelAnimationFrame(rafHandle);
    },
  };
}
