import { getOverlayDocument, showAcceptPrompt } from "./prompt";
import { findReadyCheck, type ReadyCheck } from "./ready-check";

const READY_CHECK_POLL_MS = 250;

export interface DelayedAcceptOptions {
  seconds: number;
  readyCheck: ReadyCheck;
  onAccept: () => void;
  canAccept?: () => boolean;
  onUserCancel?: () => void;
}

export interface DelayedAcceptHandle {
  cancel(): void;
  readonly settled: boolean;
}

export function scheduleDelayedAccept(opts: DelayedAcceptOptions): DelayedAcceptHandle {
  if (opts.seconds <= 0) {
    if (opts.canAccept?.() !== false) opts.onAccept();
    return {
      cancel() {},
      settled: true,
    };
  }
  const { container, button } = opts.readyCheck;
  const framePath = location.pathname;
  const topPath = getOverlayDocument()?.location.pathname;
  const navigated = () =>
    location.pathname !== framePath || getOverlayDocument()?.location.pathname !== topPath;
  let settled = false;
  let watchdogId = 0;
  const settle = (): void => {
    settled = true;
    window.clearInterval(watchdogId);
    window.removeEventListener("pagehide", cancel);
    button.removeEventListener("click", cancel, true);
  };

  const prompt = showAcceptPrompt({
    seconds: opts.seconds,
    onAccept: () => {
      if (settled) return;
      if (opts.canAccept?.() === false) return cancel();
      // A route change or a replacement dialog can outlive the last timer tick.
      const current = findReadyCheck();
      if (navigated() || current?.container !== container || current.button !== button) {
        cancel();
        return;
      }
      settle();
      opts.onAccept();
    },
    onCancel: () => {
      if (settled) return;
      settle();
      opts.onUserCancel?.();
    },
  });

  function cancel(): void {
    if (settled) return;
    settle();
    prompt.dismiss();
  }
  // Manual acceptance ends the countdown before it can fire a second click.
  window.addEventListener("pagehide", cancel);
  button.addEventListener("click", cancel, true);
  watchdogId = window.setInterval(() => {
    if (navigated() || !container.isConnected || !container.contains(button)) {
      cancel();
    }
  }, READY_CHECK_POLL_MS);
  return {
    cancel,
    get settled() {
      return settled;
    },
  };
}
