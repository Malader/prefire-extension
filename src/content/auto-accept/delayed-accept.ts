/**
 * Delayed-accept scheduler: the one place that decides WHEN a detected
 * ready-check is actually clicked. Wraps the countdown popup (prompt.ts) and
 * owns the cancellation matrix:
 *
 *   - `seconds` <= 0 → click immediately, no popup (the user opted out of the
 *     cancel window entirely);
 *   - the FACEIT ready-check disappears mid-wait, because it was accepted
 *     elsewhere or the match was cancelled → a watchdog poll cancels the
 *     pending click and dismisses the popup;
 *   - the returned handle's `cancel()` → external cancellation (the feature or
 *     the master switch was turned off mid-wait, or teardown ran);
 *   - the user presses Cancel in the popup → cancelled, and reported through
 *     `onUserCancel` so the caller can suppress re-detection for a while.
 *
 * Exactly one of accept/cancel ever runs (the `settled` latch), so a late timer
 * or watchdog tick can never double-fire.
 */

import { showAcceptPrompt } from "./prompt";
import type { ReadyCheck } from "./ready-check";

const LOG = "[Prefire auto-accept]";

/** How often the watchdog re-checks that the ready-check is still on screen. */
const READY_CHECK_POLL_MS = 250;

export interface DelayedAcceptOptions {
  /** Countdown seconds before the accept click. <= 0 → click immediately. */
  seconds: number;
  /** The detected ready-check; watched so a vanished match cancels the click. */
  readyCheck: ReadyCheck;
  /** Performs the actual accept click. */
  onAccept: () => void;
  /** The user pressed Cancel in the countdown popup. */
  onUserCancel?: () => void;
  /** Log scheduling/cancellation to the console (prefixed). Default false. */
  debug?: boolean;
}

export interface DelayedAcceptHandle {
  /** Cancel the pending accept (no-op once accepted or already cancelled). */
  cancel(reason?: string): void;
  /** True once the accept fired or the schedule was cancelled. */
  readonly settled: boolean;
}

export function scheduleDelayedAccept(opts: DelayedAcceptOptions): DelayedAcceptHandle {
  const debug = opts.debug ?? false;

  if (opts.seconds <= 0) {
    if (debug) console.info(`${LOG} delay is 0 — accepting immediately`);
    opts.onAccept();
    return {
      cancel() {},
      settled: true,
    };
  }

  let settled = false;
  let watchdogId = 0;

  const settle = (): void => {
    settled = true;
    window.clearInterval(watchdogId);
  };

  if (debug) console.info(`${LOG} accept scheduled in ${opts.seconds}s (cancellable)`);

  const prompt = showAcceptPrompt({
    seconds: opts.seconds,
    onAccept: () => {
      if (settled) return;
      settle();
      opts.onAccept();
    },
    onCancel: () => {
      if (settled) return;
      settle();
      if (debug) console.info(`${LOG} pending accept cancelled (user pressed «Отменить»)`);
      opts.onUserCancel?.();
    },
  });

  const cancel = (reason = "cancelled"): void => {
    if (settled) return;
    settle();
    prompt.dismiss();
    if (debug) console.info(`${LOG} pending accept cancelled (${reason})`);
  };

  // Watchdog: if the ready-check leaves the DOM before the countdown finishes
  // (someone else accepted, the match got cancelled, FACEIT re-rendered), the
  // pending click must die with it, clicking a detached button is at best a
  // no-op and at worst acts on whatever replaced the dialog.
  watchdogId = window.setInterval(() => {
    const { container, button } = opts.readyCheck;
    if (!container.isConnected || !button.isConnected) {
      cancel("ready-check disappeared");
    }
  }, READY_CHECK_POLL_MS);

  return {
    cancel,
    get settled() {
      return settled;
    },
  };
}
