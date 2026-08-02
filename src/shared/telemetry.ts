import {
  TELEMETRY_FLUSH_THRESHOLD,
  TELEMETRY_MAX_QUEUE,
} from "./constants";

const INSTALL_ID_KEY = "prefire.installId";
const FETCH_TIMEOUT_MS = 8000;

export interface TelemetryConfig {
  /** Empty string => fully dormant (no network at all). */
  baseUrl: string;
  extVersion: string;
  isEnabled: () => Promise<boolean>;
  flushThreshold?: number;
  maxQueue?: number;
}

interface QueuedEvent {
  name: string;
  ts: number;
  props: Record<string, unknown>;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Anonymous usage telemetry + presence client. Lives in the service worker.
 * Every method is a silent no-op when baseUrl is empty or `isEnabled` says no
 * (the caller wires that to the master kill-switch), and never throws on
 * network failure.
 */
export class TelemetryClient {
  private queue: QueuedEvent[] = [];
  private readonly sessionId = crypto.randomUUID();
  private readonly flushThreshold: number;
  private readonly maxQueue: number;

  constructor(private readonly cfg: TelemetryConfig) {
    this.flushThreshold = cfg.flushThreshold ?? TELEMETRY_FLUSH_THRESHOLD;
    this.maxQueue = cfg.maxQueue ?? TELEMETRY_MAX_QUEUE;
  }

  private async active(): Promise<boolean> {
    return Boolean(this.cfg.baseUrl) && (await this.cfg.isEnabled());
  }

  async installId(): Promise<string> {
    const got = await chrome.storage.local.get(INSTALL_ID_KEY);
    const existing = (got as Record<string, unknown>)[INSTALL_ID_KEY];
    if (typeof existing === "string" && existing) return existing;
    const id = crypto.randomUUID();
    await chrome.storage.local.set({ [INSTALL_ID_KEY]: id });
    return id;
  }

  async trackEvent(name: string, props: Record<string, unknown> = {}): Promise<void> {
    if (!(await this.active())) return;
    this.queue.push({ name, ts: Date.now(), props });
    if (this.queue.length > this.maxQueue) {
      this.queue.splice(0, this.queue.length - this.maxQueue);
    }
    if (this.queue.length >= this.flushThreshold) await this.flush();
  }

  async flush(): Promise<void> {
    if (!(await this.active()) || this.queue.length === 0) return;
    const events = this.queue.splice(0, this.queue.length);
    try {
      await fetch(`${trimSlash(this.cfg.baseUrl)}/v1/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          install_id: await this.installId(),
          session_id: this.sessionId,
          ext_version: this.cfg.extVersion,
          events,
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      /* offline/backend down, drop the batch to avoid unbounded growth */
    }
  }

  async heartbeat(): Promise<void> {
    if (!(await this.active())) return;
    try {
      await fetch(`${trimSlash(this.cfg.baseUrl)}/v1/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          install_id: await this.installId(),
          ext_version: this.cfg.extVersion,
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      /* ignore */
    }
  }

  async fetchOnline(): Promise<{ online: number; today: number } | null> {
    if (!this.cfg.baseUrl) return null;
    try {
      const res = await fetch(`${trimSlash(this.cfg.baseUrl)}/v1/stats/online`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { online?: unknown; today?: unknown };
      return { online: Number(data.online) || 0, today: Number(data.today) || 0 };
    } catch {
      return null;
    }
  }
}
