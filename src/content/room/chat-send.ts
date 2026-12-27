const OWN_INJECTION_SELECTOR =
  "[data-prefire-position-picker],[data-prefire-inline],[data-prefire-replay-panel]";

const FOREIGN_SURFACE_SELECTOR =
  '[class*="Sidebar"],[class*="Portal"],[class*="Modal"],[class*="Notification"],' +
  '[class*="Search"],[data-popper-placement]';

const ROOM_CHAT_MARKER = '[class*="RenderMatchRoom"]';

function isOurs(el: Element): boolean {
  return el.closest(OWN_INJECTION_SELECTOR) !== null;
}

function inForeignSurface(el: Element): boolean {
  const surface = el.closest(FOREIGN_SURFACE_SELECTOR);
  if (surface === null) return false;

  const marker = el.closest(ROOM_CHAT_MARKER);
  if (marker !== null && surface.contains(marker)) return false;
  return el.querySelector(ROOM_CHAT_MARKER) === null;
}

function isCandidate(el: Element): boolean {
  if (isOurs(el)) return false;
  if (inForeignSurface(el)) return false;
  if (el.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]')) return false;
  if (
    el.matches(':disabled,[aria-readonly="true"]') ||
    (el instanceof HTMLTextAreaElement && el.readOnly)
  )
    return false;
  for (let node: Element | null = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

const TEAM_HEADER_RE = /команд|team/i;

export function findTeamChatInput(root: ParentNode): HTMLTextAreaElement | HTMLElement | null {
  const sections = Array.from(
    root.querySelectorAll<HTMLElement>('div[class*="ChatSection__Container"]'),
  ).filter((s) => !isOurs(s) && !inForeignSurface(s));
  if (sections.length === 0) return null;

  const headerOf = (s: HTMLElement): string =>
    s.querySelector('[class*="ChatSection__Header"]')?.textContent?.trim() ?? "";
  // Some localized rooms have no recognizable header. Only use the position
  // of the team chat when the page presents exactly two chat sections.
  const byHeader = sections.filter((s) => TEAM_HEADER_RE.test(headerOf(s)));

  if (byHeader.length > 1) return null;
  const team = byHeader[0] ?? (sections.length === 2 ? sections[1] : null);
  if (!team) return null;

  const ta = team.querySelector<HTMLTextAreaElement>("textarea");
  if (ta && isCandidate(ta)) return ta;
  const ce = team.querySelector<HTMLElement>('[contenteditable="true"]');
  if (ce && isCandidate(ce)) return ce;
  return null;
}

function setTextareaValue(ta: HTMLTextAreaElement, text: string): void {
  const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  if (desc && desc.set) {
    desc.set.call(ta, text);
  } else {
    ta.value = text;
  }
}

function pressEnter(target: HTMLElement, stillCurrent: () => boolean): void {
  const init = {
    bubbles: true,
    cancelable: true,
    key: "Enter",
    code: "Enter",
    keyCode: 13,
    which: 13,
  } as KeyboardEventInit;
  const unhandled = target.dispatchEvent(new KeyboardEvent("keydown", init));
  if (unhandled && stillCurrent()) target.dispatchEvent(new KeyboardEvent("keyup", init));
}

function findSendButton(input: HTMLElement): HTMLButtonElement | null {
  const section = input.closest('[class*="ChatSection__Container"]');
  const scope = input.closest("form") ?? input.parentElement?.closest('[class*="Chat"]');
  if (!scope) return null;
  if (section && !section.contains(scope)) return null;
  const submit = scope.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit && !isOurs(submit)) return submit;
  for (const btn of scope.querySelectorAll<HTMLButtonElement>("button[aria-label]")) {
    const label = btn.getAttribute("aria-label") ?? "";
    if (label.toLowerCase().includes("send") && !isOurs(btn)) return btn;
  }
  return null;
}

const EDITOR_UPDATE_MS = 80;

export function readValue(input: HTMLElement): string {
  return input instanceof HTMLTextAreaElement || input.tagName === "TEXTAREA"
    ? (input as HTMLTextAreaElement).value
    : (input.textContent ?? "");
}

export async function sendChatMessage(
  input: HTMLElement,
  text: string,
  isCurrent: () => boolean = () => true,
  verifySettings: () => Promise<boolean> = async () => true,
): Promise<boolean> {
  const usable = () => input.isConnected && isCandidate(input) && isCurrent();
  if (!input || !text || !usable() || readValue(input) !== "") return false;
  const textarea = input instanceof HTMLTextAreaElement;
  // Use one send action. A delayed input clear cannot tell us whether Enter worked.
  const button = textarea ? null : findSendButton(input);
  const write = (value: string): void => {
    if (textarea) setTextareaValue(input, value);
    else input.textContent = value;
  };
  const update = new Event("input", { bubbles: true });
  let edited = false;
  const onEdit = (event: Event) => {
    if (event !== update) edited = true;
  };
  const ours = () => !edited && readValue(input) === text;
  const ready = () => usable() && ours();
  let dispatched = false;
  const onManualSend = () => {
    if (ours()) dispatched = true;
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) onManualSend();
  };
  // Manual submission during the editor update also counts as the one send.
  if (button) {
    button.addEventListener("click", onManualSend, true);
    input.addEventListener("keydown", onKey, true);
  }
  input.addEventListener("input", onEdit, true);
  input.addEventListener("beforeinput", onEdit, true);
  try {
    write(text);
    input.dispatchEvent(update);
    if (dispatched) return true;
    if (!ready()) return false;
    if (button) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, EDITOR_UPDATE_MS));
      if (dispatched) return true;
      if (!ready() || !(await verifySettings()) || !ready()) return dispatched;
      if (dispatched) return true;
      if (button !== findSendButton(input) || !button.isConnected || !isCandidate(button)) return false;
      dispatched = true;
      button.click();
    } else {
      dispatched = true;
      pressEnter(input, ready);
    }
    return true;
  } catch (error) {
    // After dispatch, delivery is unknown. A retry could duplicate the message.
    if (dispatched) return true;
    throw error;
  } finally {
    button?.removeEventListener("click", onManualSend, true);
    input.removeEventListener("keydown", onKey, true);
    input.removeEventListener("input", onEdit, true);
    input.removeEventListener("beforeinput", onEdit, true);
    // Never clear a draft that the user started or edited during the wait.
    if (!dispatched && input.isConnected && ours()) {
      write("");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
}
