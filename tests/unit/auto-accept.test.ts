import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findReadyCheck,
  isAcceptText,
  isDeclineText,
  isHandled,
  markHandled,
  modalAncestor,
  HANDLED_ATTR,
} from "../../src/content/auto-accept/ready-check";
import { AutoAcceptWatcher } from "../../src/content/auto-accept/watcher";
import { showAcceptPrompt, getOverlayDocument } from "../../src/content/auto-accept/prompt";

// Class-INDEPENDENT detection: the markup below deliberately uses no FACEIT
// class names (FACEIT's new web-next frontend dropped the old ones). A ready
// check is "an affirmative button inside a modal/overlay that isn't a
// cookie/consent/terms dialog".

let mounted: HTMLElement[] = [];

function mount(html: string): HTMLElement {
  const wrap = document.createElement("div");
  wrap.innerHTML = html.trim();
  const node = wrap.firstElementChild as HTMLElement;
  document.body.appendChild(node);
  mounted.push(node);
  return node;
}

/** A generic modern ready-check modal (role=dialog), no FACEIT classes. */
function readyDialog(label = "Accept", extra = ""): string {
  return `
    <div role="dialog" aria-modal="true">
      <h2>Match ready</h2>
      <p>Confirm your match</p>
      ${extra}
      <button type="button">${label}</button>
    </div>`;
}

afterEach(() => {
  for (const n of mounted) n.remove();
  mounted = [];
  document
    .querySelectorAll(`[${HANDLED_ATTR}]`)
    .forEach((el) => el.removeAttribute(HANDLED_ATTR));
});

describe("findReadyCheck", () => {
  it("finds the accept button in a role=dialog modal (English)", () => {
    const dialog = mount(readyDialog("Accept"));
    const rc = findReadyCheck();
    expect(rc?.button.textContent).toBe("Accept");
    expect(rc?.container).toBe(dialog);
  });

  it("finds the affirmative button in Russian (Готов / Принять)", () => {
    const d1 = mount(readyDialog("Готов"));
    expect(findReadyCheck()?.button.textContent).toBe("Готов");
    d1.remove();
    mount(readyDialog("Принять"));
    expect(findReadyCheck()?.button.textContent).toBe("Принять");
  });

  it("returns null when there is no ready-check", () => {
    mount(`<div role="dialog"><p>Some other dialog</p><button>Open</button></div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("never picks a decline / cancel button", () => {
    mount(`<div role="dialog"><h2>Match ready</h2><button>Cancel</button></div>`);
    expect(findReadyCheck()).toBeNull();
    mount(`<div role="dialog"><h2>Матч</h2><button>Отмена</button></div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("picks Accept when Accept and Decline coexist", () => {
    mount(`<div role="dialog"><button>Decline</button><button>Accept</button></div>`);
    expect(findReadyCheck()?.button.textContent).toBe("Accept");
  });

  it("refuses a cookie-consent dialog with an Accept button", () => {
    mount(`
      <div role="dialog">
        <h2>We value your privacy</h2>
        <p>We use cookies to improve your experience.</p>
        <button>Accept all</button>
      </div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("refuses a terms/agreement dialog", () => {
    mount(`<div role="dialog"><h2>Terms of service</h2><p>agreement</p><button>Accept</button></div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("refuses a party-invite popup (EN: 'invited you')", () => {
    mount(`
      <div role="dialog">
        <h2>Party invite</h2>
        <p>PlayerX invited you to join their party.</p>
        <button>Accept</button>
      </div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("refuses to accept a group invitation or a friend request (RU)", () => {
    mount(`<div role="dialog"><p>Nomad приглашает вас в группу</p><button>Принять</button></div>`);
    expect(findReadyCheck()).toBeNull();
    mount(`<div role="dialog"><p>Игрок хочет добавить вас в друзья</p><button>Принять</button></div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("ignores a bare accept button that is NOT inside any modal/overlay", () => {
    mount(`<div><button>Accept</button></div>`);
    expect(findReadyCheck()).toBeNull();
  });

  it("ignores disabled and hidden accept buttons, prefers the live one", () => {
    const d = mount(`
      <div role="dialog"><h2>Match ready</h2>
        <button disabled>Accept</button>
        <button style="display:none">Accept</button>
        <button>Accept</button>
      </div>`);
    const rc = findReadyCheck();
    expect(rc?.container).toBe(d);
    expect((rc?.button as HTMLButtonElement).disabled).toBe(false);
    expect(rc?.button.style.display).not.toBe("none");
  });

  it("detects the overlay via a modal-ish class name too (no role)", () => {
    const m = mount(`<div class="QueuePopup__overlay"><h2>Ready</h2><button>Готов</button></div>`);
    expect(findReadyCheck()?.container).toBe(m);
  });

  it("matches an affirmative aria-label when the button text is an icon", () => {
    mount(`<div role="dialog"><h2>Match ready</h2><button aria-label="Accept match"><svg></svg></button></div>`);
    expect(findReadyCheck()).not.toBeNull();
  });
});

describe("queryAllDeep / shadow DOM", () => {
  it("finds an accept button inside an open shadow root", () => {
    const host = mount(`<div></div>`);
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<div role="dialog"><h2>Match ready</h2><button>Accept</button></div>`;
    const rc = findReadyCheck();
    expect(rc?.button.textContent).toBe("Accept");
  });
});

describe("modalAncestor", () => {
  it("returns the dialog ancestor", () => {
    mount(readyDialog("Accept"));
    const btn = document.querySelector("button")!;
    expect(modalAncestor(btn)?.getAttribute("role")).toBe("dialog");
  });
  it("returns null for an element in plain page chrome", () => {
    mount(`<div><span><button>x</button></span></div>`);
    expect(modalAncestor(document.querySelector("button")!)).toBeNull();
  });
});

describe("label matchers", () => {
  it("recognises accept words across locales", () => {
    for (const w of ["Accept", "Ready", "Готов", "Принять", "Akzeptieren", "Aceptar"]) {
      expect(isAcceptText(w)).toBe(true);
    }
  });
  it("recognises decline words and refuses them as accept", () => {
    for (const w of ["Cancel", "Decline", "Отмена", "Leave", "Abbrechen"]) {
      expect(isDeclineText(w)).toBe(true);
      expect(isAcceptText(w)).toBe(false);
    }
  });
  it("rejects empty / unknown / overly-long labels", () => {
    expect(isAcceptText("")).toBe(false);
    expect(isAcceptText(null)).toBe(false);
    expect(isAcceptText("a".repeat(60))).toBe(false);
  });
});

describe("handled stamp", () => {
  it("marks and detects a handled container", () => {
    const d = mount(readyDialog("Accept"));
    expect(isHandled(d)).toBe(false);
    markHandled(d);
    expect(isHandled(d)).toBe(true);
  });
});

describe("AutoAcceptWatcher.tryAccept", () => {
  it("clicks immediately when no handler is given, once per ready-check", () => {
    const dialog = mount(readyDialog("Accept"));
    const button = dialog.querySelector("button")!;
    const clicks = vi.fn();
    button.addEventListener("click", clicks);
    const watcher = new AutoAcceptWatcher();

    expect(watcher.tryAccept()).toBe(true);
    expect(isHandled(dialog)).toBe(true);
    expect(clicks.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(watcher.tryAccept()).toBe(false);
  });

  it("hands off to onReadyCheck and only clicks when accept() is invoked", () => {
    const dialog = mount(readyDialog("Accept"));
    const button = dialog.querySelector("button")!;
    const clicks = vi.fn();
    button.addEventListener("click", clicks);
    let captured: (() => void) | null = null;
    const onReadyCheck = vi.fn((accept: () => void) => {
      captured = accept;
    });
    const watcher = new AutoAcceptWatcher({ onReadyCheck });

    expect(watcher.tryAccept()).toBe(true);
    expect(onReadyCheck).toHaveBeenCalledTimes(1);
    expect(clicks).not.toHaveBeenCalled(); // grace window: not clicked yet
    captured!();
    expect(clicks.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(watcher.tryAccept()).toBe(false); // already handled
  });

  it("does nothing when there is no ready-check", () => {
    expect(new AutoAcceptWatcher().tryAccept()).toBe(false);
  });

  it("does not act inside a cookie dialog", () => {
    mount(`<div role="dialog"><p>cookies policy</p><button>Accept</button></div>`);
    const onReadyCheck = vi.fn();
    expect(new AutoAcceptWatcher({ onReadyCheck }).tryAccept()).toBe(false);
    expect(onReadyCheck).not.toHaveBeenCalled();
  });

  it("suppressFor() ignores ready-checks during the window", () => {
    mount(readyDialog("Accept"));
    const watcher = new AutoAcceptWatcher();
    watcher.suppressFor(10000);
    expect(watcher.tryAccept()).toBe(false);
  });
});

describe("showAcceptPrompt (3s grace window)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.getElementById("prefire-autoaccept-prompt")?.remove();
  });

  it("renders into the top-level document (so an iframe can't hide it)", () => {
    expect(getOverlayDocument()).toBe(document);
    showAcceptPrompt({ seconds: 3, onAccept: () => {}, onCancel: () => {} });
    expect(document.getElementById("prefire-autoaccept-prompt")).not.toBeNull();
  });

  it("accepts after the countdown when not cancelled", () => {
    const onAccept = vi.fn();
    const onCancel = vi.fn();
    showAcceptPrompt({ seconds: 3, onAccept, onCancel });
    expect(onAccept).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("does NOT accept when the user clicks Cancel in time", () => {
    const onAccept = vi.fn();
    const onCancel = vi.fn();
    showAcceptPrompt({ seconds: 3, onAccept, onCancel });
    const host = document.getElementById("prefire-autoaccept-prompt")!;
    const cancel = host.shadowRoot!.querySelector<HTMLButtonElement>(".pf-cancel")!;
    cancel.click();
    expect(onCancel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(onAccept).not.toHaveBeenCalled();
  });
});
