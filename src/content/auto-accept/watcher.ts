/**
 * Watches the page for FACEIT's match-ready popup. On a fresh ready-check it
 * hands control to the caller via `onReadyCheck(accept)`, the caller decides
 * the UX (e.g. show a 3s grace popup with a cancel button, then call accept()).
 * If no handler is given it accepts immediately (used by tests / headless).
 *
 * Detection (ready-check.ts) is class-independent so it survives FACEIT
 * redesigns. We re-scan on every DOM mutation plus a low-frequency interval
 * safety net, and stamp the container so we act exactly once per ready-check.
 */

import { findReadyCheck, isHandled, markHandled } from "./ready-check";
import type { ReadyCheck } from "./ready-check";

export interface AutoAcceptWatcherOptions {
  /**
   * Called when a fresh match ready-check appears. `accept()` clicks the accept
   * button. When omitted, the watcher clicks immediately.
   */
  onReadyCheck?: (accept: () => void, info: ReadyCheck) => void;
  /** Safety-net poll interval. Defaults to 500ms. */
  intervalMs?: number;
  /** Log diagnostics to the console (prefixed). Defaults to false. */
  debug?: boolean;
}

const LOG = "[Prefire auto-accept]";

export class AutoAcceptWatcher {
  private readonly onReadyCheck?: (accept: () => void, info: ReadyCheck) => void;
  private readonly intervalMs: number;
  private readonly debug: boolean;
  private observer: MutationObserver | null = null;
  private intervalId: number | null = null;
  private running = false;
  private suppressUntil = 0;

  constructor(options: AutoAcceptWatcherOptions = {}) {
    this.onReadyCheck = options.onReadyCheck;
    this.intervalMs = options.intervalMs ?? 500;
    this.debug = options.debug ?? false;
  }

  /** Begin watching. Idempotent. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.observer = new MutationObserver(() => this.tryAccept());
    const target = document.body ?? document.documentElement;
    this.observer.observe(target, { childList: true, subtree: true });
    this.intervalId = window.setInterval(() => this.tryAccept(), this.intervalMs);
    if (this.debug) console.info(`${LOG} armed (watching for match-ready popup)`);
    this.tryAccept();
  }

  /** Stop watching and release resources. Idempotent. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.observer?.disconnect();
    this.observer = null;
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.debug) console.info(`${LOG} stopped`);
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Ignore ready-checks for `ms` (e.g. after the user cancels, so a re-render
   * of the same match doesn't immediately re-prompt). */
  suppressFor(ms: number): void {
    this.suppressUntil = Date.now() + ms;
  }

  /**
   * Single detection pass. Exposed for tests / manual diagnosis; normally driven
   * by the observer/interval.
   */
  tryAccept(): boolean {
    if (Date.now() < this.suppressUntil) return false;

    let found: ReadyCheck | null;
    try {
      found = findReadyCheck();
    } catch (e) {
      if (this.debug) console.warn(`${LOG} scan error`, e);
      return false;
    }
    if (!found) return false;
    if (isHandled(found.container)) return false;

    // Stamp BEFORE handing off so a re-render can't start a second countdown.
    markHandled(found.container);
    const target = found;
    const label = (target.button.textContent ?? "").replace(/\s+/g, " ").trim();
    const accept = (): void => {
      clickButton(target.button);
      if (this.debug) console.info(`${LOG} accepted match — clicked "${label}"`);
    };

    if (this.debug) console.info(`${LOG} match found — "${label}"`);
    if (this.onReadyCheck) this.onReadyCheck(accept, target);
    else accept();
    return true;
  }
}

/** Native click plus a synthetic bubbling MouseEvent, React occasionally
 * ignores a bare `.click()`, so we send both. */
function clickButton(button: HTMLElement): void {
  button.click();
  button.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true, view: window }),
  );
}
