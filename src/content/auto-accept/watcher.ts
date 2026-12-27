import { findReadyCheck, isHandled, markHandled, type ReadyCheck } from "./ready-check";

export interface AutoAcceptWatcherOptions {
  onReadyCheck?: (accept: () => void, info: ReadyCheck) => void;
  intervalMs?: number;
}

export class AutoAcceptWatcher {
  private readonly onReadyCheck?: (accept: () => void, info: ReadyCheck) => void;
  private readonly intervalMs: number;
  private observer: MutationObserver | null = null;
  private intervalId: number | null = null;
  private running = false;
  private suppressUntil = 0;

  constructor(options: AutoAcceptWatcherOptions = {}) {
    this.onReadyCheck = options.onReadyCheck;
    this.intervalMs = options.intervalMs ?? 500;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.observer = new MutationObserver(() => this.tryAccept());

    const target = document.body ?? document.documentElement;
    this.observer.observe(target, { childList: true, subtree: true });
    this.intervalId = window.setInterval(() => this.tryAccept(), this.intervalMs);
    this.tryAccept();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.observer?.disconnect();
    this.observer = null;
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  get isRunning(): boolean {
    return this.running;
  }

  suppressFor(ms: number): void {
    this.suppressUntil = Math.max(this.suppressUntil, Date.now() + ms);
  }

  tryAccept(): boolean {
    if (Date.now() < this.suppressUntil) return false;
    let readyCheck: ReadyCheck | null;
    try {
      readyCheck = findReadyCheck();
    } catch {
      return false;
    }
    if (!readyCheck || isHandled(readyCheck.container)) return false;

    // Both the observer and the timer can see the same dialog while the countdown runs.
    markHandled(readyCheck.container);
    const { button } = readyCheck;
    let clicked = false;
    const accept = () => {
      if (clicked || !button.isConnected) return;
      clicked = true;
      // The native click already bubbles to delegated listeners.
      button.click();
    };
    if (this.onReadyCheck) this.onReadyCheck(accept, readyCheck);
    else accept();
    return true;
  }
}
