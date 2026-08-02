import { sendMessage } from "../../shared/messaging";

/** Fire-and-forget usage event from a content script. Never throws. */
export function track(name: string, props?: Record<string, unknown>): void {
  void sendMessage({ kind: "track", name, props }).catch(() => {});
}
