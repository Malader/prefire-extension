import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scheduleDelayedAccept } from "../../src/content/auto-accept/delayed-accept";
import type { ReadyCheck } from "../../src/content/auto-accept/ready-check";

// The delayed-accept scheduler: wraps the match-found countdown popup and owns
// the cancellation matrix, the pending click must die when the FACEIT
// ready-check disappears mid-wait, when the caller cancels (feature or master
// switch toggled off), or when the user presses Cancel. 0 seconds = click
// immediately, no popup.

const HOST_ID = "prefire-autoaccept-prompt";

function mountReadyCheck(): ReadyCheck {
  const container = document.createElement("div");
  container.setAttribute("role", "dialog");
  container.innerHTML = `<h2>Match ready</h2><button type="button">Принять</button>`;
  document.body.appendChild(container);
  return { container, button: container.querySelector("button")! };
}

function promptHost(): HTMLElement | null {
  return document.getElementById(HOST_ID);
}

let infoSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  infoSpy.mockRestore();
  document.body.innerHTML = "";
});

describe("scheduleDelayedAccept — N-second delay", () => {
  it("fires the accept after the configured delay — and NOT before", () => {
    const rc = mountReadyCheck();
    const onAccept = vi.fn();
    scheduleDelayedAccept({ seconds: 5, readyCheck: rc, onAccept });

    expect(onAccept).not.toHaveBeenCalled();
    const host = promptHost();
    expect(host).not.toBeNull();
    expect(host!.shadowRoot!.querySelector(".pf-sub")!.textContent).toBe(
      "Принимаю через 5 с…",
    );

    vi.advanceTimersByTime(4000);
    expect(onAccept).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(onAccept).toHaveBeenCalledTimes(1);
  });

  it("logs the scheduled delay with the [Prefire auto-accept] tag", () => {
    scheduleDelayedAccept({ seconds: 5, readyCheck: mountReadyCheck(), onAccept: vi.fn(), debug: true });
    expect(infoSpy).toHaveBeenCalledWith(
      "[Prefire auto-accept] accept scheduled in 5s (cancellable)",
    );
  });
});

describe("scheduleDelayedAccept — 0 seconds means immediately", () => {
  it("clicks immediately and shows no countdown popup", () => {
    const rc = mountReadyCheck();
    const onAccept = vi.fn();
    const handle = scheduleDelayedAccept({ seconds: 0, readyCheck: rc, onAccept });
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(promptHost()).toBeNull();
    expect(handle.settled).toBe(true);
    handle.cancel("noop after settle"); // must be a safe no-op
    expect(onAccept).toHaveBeenCalledTimes(1);
  });
});

describe("scheduleDelayedAccept — cancellation matrix", () => {
  it("cancels when the ready-check disappears mid-wait (match gone)", () => {
    const rc = mountReadyCheck();
    const onAccept = vi.fn();
    scheduleDelayedAccept({ seconds: 5, readyCheck: rc, onAccept, debug: true });

    vi.advanceTimersByTime(1000);
    rc.container.remove(); // accepted by someone else / match cancelled
    vi.advanceTimersByTime(500); // watchdog poll notices

    expect(promptHost()).toBeNull(); // countdown popup dismissed
    vi.advanceTimersByTime(15000);
    expect(onAccept).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledWith(
      "[Prefire auto-accept] pending accept cancelled (ready-check disappeared)",
    );
  });

  it("cancels via the external handle (feature toggled off mid-wait)", () => {
    const rc = mountReadyCheck();
    const onAccept = vi.fn();
    const handle = scheduleDelayedAccept({ seconds: 5, readyCheck: rc, onAccept, debug: true });

    vi.advanceTimersByTime(2000);
    handle.cancel("auto-accept disabled");
    expect(handle.settled).toBe(true);
    expect(promptHost()).toBeNull();

    vi.advanceTimersByTime(15000);
    expect(onAccept).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledWith(
      "[Prefire auto-accept] pending accept cancelled (auto-accept disabled)",
    );
  });

  it("Cancel stops the accept and reports onUserCancel", () => {
    const rc = mountReadyCheck();
    const onAccept = vi.fn();
    const onUserCancel = vi.fn();
    scheduleDelayedAccept({ seconds: 5, readyCheck: rc, onAccept, onUserCancel });

    const cancelBtn = promptHost()!.shadowRoot!.querySelector<HTMLButtonElement>(".pf-cancel")!;
    expect(cancelBtn.textContent).toBe("Отменить");
    cancelBtn.click();

    expect(onUserCancel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15000);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it("cancel() after the accept already fired is a no-op", () => {
    const rc = mountReadyCheck();
    const onAccept = vi.fn();
    const handle = scheduleDelayedAccept({ seconds: 2, readyCheck: rc, onAccept });
    vi.advanceTimersByTime(2000);
    expect(onAccept).toHaveBeenCalledTimes(1);
    handle.cancel("too late");
    expect(onAccept).toHaveBeenCalledTimes(1);
  });
});
