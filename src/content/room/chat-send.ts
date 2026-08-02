// Best-effort sender for the FACEIT match-room chat.
//
// FACEIT's chat DOM is not a stable contract (styled-components class hashes,
// occasional markup reshuffles), so this module deliberately uses WIDE
// selectors: "a textarea / contenteditable somewhere inside a container whose
// class mentions Chat". Deliberately NO page-wide fallback: typing into and
// submitting an arbitrary textarea (a report dialog, a support form) is far
// worse than a missed chat message. It may miss after a FACEIT redesign,
// callers must treat a `null` input / `false` send as a soft failure (see
// position-picker).
//
// No chrome.* and no i18n here, pure DOM, unit-testable under happy-dom.

/** Containers the extension itself injected, never treat them as FACEIT chat. */
const OWN_INJECTION_SELECTOR =
  "[data-prefire-position-picker],[data-prefire-inline],[data-prefire-replay-panel]";

/**
 * FACEIT surfaces that are NOT the room chat but whose class chain also
 * mentions "Chat": the site-wide chat and DM drawer lives in the account
 * sidebar, and popovers and modals mount through portals. Sending a callout
 * into a private message or someone else's conversation is far worse than not
 * sending it at all, and this module is already required to degrade to a
 * "chat not found" state. The set mirrors NON_ROSTER_CONTEXT_SELECTOR in
 * faceit-selectors.ts.
 */
const FOREIGN_SURFACE_SELECTOR =
  '[class*="Sidebar"],[class*="Portal"],[class*="Modal"],[class*="Notification"],' +
  '[class*="Search"],[data-popper-placement]';

function isOurs(el: Element): boolean {
  return el.closest(OWN_INJECTION_SELECTOR) !== null;
}

function inForeignSurface(el: Element): boolean {
  return el.closest(FOREIGN_SURFACE_SELECTOR) !== null;
}

/** Cheap "not obviously hidden" check. Deliberately does NOT use offsetParent /
 *  getBoundingClientRect: happy-dom doesn't lay out, and on the live page a
 *  chat input that exists in the DOM is normally interactable. */
function isCandidate(el: Element): boolean {
  if (isOurs(el)) return false;
  if (inForeignSurface(el)) return false;
  if ((el as HTMLElement).hidden) return false;
  if (el instanceof HTMLTextAreaElement && el.disabled) return false;
  const style = (el as HTMLElement).style;
  if (style && style.display === "none") return false;
  return true;
}

/**
 * Locate the room-chat input inside `root` (normally `document`).
 *
 * Search order:
 *  (a) `textarea` inside a container whose class contains "Chat";
 *  (b) `[contenteditable="true"]` inside such a container.
 *
 * There is deliberately no page-wide fallback: a mis-targeted textarea would
 * get the message TYPED AND SUBMITTED into a foreign form. Anything inside the
 * extension's own injected UI, or inside another surface such as the DM
 * sidebar, a portal or a modal, is skipped.
 */
export function findChatInput(root: ParentNode): HTMLTextAreaElement | HTMLElement | null {
  for (const ta of root.querySelectorAll<HTMLTextAreaElement>('[class*="Chat"] textarea')) {
    if (isCandidate(ta)) return ta;
  }
  for (const ce of root.querySelectorAll<HTMLElement>('[class*="Chat"] [contenteditable="true"]')) {
    if (isCandidate(ce)) return ce;
  }
  return null;
}

/** The team-chat section heading, in either language. Taken from a live room,
 *  where each section carries a ChatSection__Header with its name. */
const TEAM_HEADER_RE = /команд|team/i;

/**
 * The input of the TEAM chat specifically. A room page has exactly two
 * `ChatSection__Container` sections, the general one and the team one. They are
 * NOT told apart by which is collapsed: the user may collapse the team chat and
 * expand the general one, and a callout would then go to the opponents. The
 * team section is identified by its `ChatSection__Header` text, and for an
 * unfamiliar locale by FACEIT's stable DOM order, where the team section comes
 * second. A message is only sent while that section is EXPANDED; if it is
 * collapsed this returns null and the caller retries. Any other markup counts
 * as unrecognised and also returns null: sending a callout to the wrong place
 * is worse than not sending it.
 */
export function findTeamChatInput(root: ParentNode): HTMLTextAreaElement | HTMLElement | null {
  const sections = Array.from(
    root.querySelectorAll<HTMLElement>('div[class*="ChatSection__Container"]'),
  ).filter((s) => !isOurs(s) && !inForeignSurface(s));
  if (sections.length !== 2) return null;

  const headerOf = (s: HTMLElement): string =>
    s.querySelector('[class*="ChatSection__Header"]')?.textContent?.trim() ?? "";
  const byHeader = sections.filter((s) => TEAM_HEADER_RE.test(headerOf(s)));
  // Both headings match the team pattern, so the markup is not recognised and
  // nothing is sent.
  if (byHeader.length > 1) return null;
  const team = byHeader[0] ?? sections[1];

  if (team.querySelector('[class*="ChatSection__Collapse"]')) return null;
  const ta = team.querySelector<HTMLTextAreaElement>("textarea");
  if (ta && isCandidate(ta)) return ta;
  const ce = team.querySelector<HTMLElement>('[contenteditable="true"]');
  if (ce && isCandidate(ce)) return ce;
  return null;
}

function setTextareaValue(ta: HTMLTextAreaElement, text: string): void {
  // React-controlled inputs ignore a plain `ta.value = ...` because React
  // patches the `value` property on the *instance*; going through the
  // prototype's native setter makes the change visible to React's next
  // `input` event read. happy-dom may not expose the descriptor the same
  // way, fall back to direct assignment there.
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  if (desc && desc.set) {
    desc.set.call(ta, text);
  } else {
    ta.value = text;
  }
}

function pressEnter(target: HTMLElement): void {
  const init = {
    bubbles: true,
    cancelable: true,
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
  } as KeyboardEventInit;
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

/** Find a send button that belongs to the same form / chat container as the
 *  input: an explicit submit button, or any button whose aria-label mentions
 *  "send". Returns null when there is none (Enter alone usually suffices). */
function findSendButton(input: HTMLElement): HTMLButtonElement | null {
  const scope = input.closest("form") ?? input.closest('[class*="Chat"]');
  if (!scope) return null;
  const submit = scope.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit && !isOurs(submit)) return submit;
  for (const btn of scope.querySelectorAll<HTMLButtonElement>("button[aria-label]")) {
    const label = btn.getAttribute("aria-label") ?? "";
    if (label.toLowerCase().includes("send") && !isOurs(btn)) return btn;
  }
  return null;
}

/** How long the Enter path gets to clear the input before the send-button
 *  fallback fires. React flushes its state (and empties the input) within a
 *  microtask/frame, 80ms is comfortably past that. */
const SEND_BUTTON_FALLBACK_MS = 80;

function readValue(input: HTMLElement): string {
  return input instanceof HTMLTextAreaElement || input.tagName === "TEXTAREA"
    ? (input as HTMLTextAreaElement).value
    : (input.textContent ?? "");
}

/**
 * Put `text` into the chat input and fire the events that make FACEIT send it:
 * a bubbling `input` event (so the React state picks the text up), then an
 * Enter keydown/keyup pair. The explicit send button (if any) is clicked only
 * as a DEFERRED fallback, and only if the input still holds our text by then,
 * i.e. Enter did not send. Clicking it synchronously would race React's async
 * input clear and double-send.
 *
 * Returns `true` once the events were dispatched. This is best-effort: `true`
 * does not guarantee FACEIT accepted the message.
 */
export function sendChatMessage(input: HTMLElement, text: string): boolean {
  if (!input || !input.isConnected) return false;

  if (input instanceof HTMLTextAreaElement || input.tagName === "TEXTAREA") {
    setTextareaValue(input as HTMLTextAreaElement, text);
  } else {
    // contenteditable (or unknown), text lives in the node's content.
    input.textContent = text;
  }
  input.dispatchEvent(new Event("input", { bubbles: true }));

  pressEnter(input);
  const button = findSendButton(input);
  if (button) {
    window.setTimeout(() => {
      if (input.isConnected && readValue(input) === text) button.click();
    }, SEND_BUTTON_FALLBACK_MS);
  }
  return true;
}
