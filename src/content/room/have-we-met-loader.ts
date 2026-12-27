import { fetchLifetimeSharedMatches, fetchSelfPlayerId, isRateLimited } from "./faceit-internal-api";
import { buildHwmHistogram, hwmSummaryFor } from "./have-we-met-data";
import type { HwmMatchRef, HwmSummary } from "./have-we-met-ui";
import {
  CONTEXT_INVALIDATED_ERROR,
  EXTENSION_DISABLED_ERROR,
  sendMessage,
  type EncounterReply,
  type EncounterRequest,
} from "../../shared/messaging";

const RETRY_MS = 5000;
const COOLDOWN_DEADLINE_MS = 5 * 60000;

function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };

    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export async function loadLobbyEncounters(
  roster: string[],
  signal: AbortSignal,
  onResult: (playerId: string, summary: HwmSummary) => void,
): Promise<void> {
  const deadline = Date.now() + COOLDOWN_DEADLINE_MS;
  const waitForBudget = async (family: "session" | "history"): Promise<boolean> => {
    while (!signal.aborted && isRateLimited(family)) {
      if (Date.now() >= deadline) return false;
      await pause(RETRY_MS, signal);
    }
    return !signal.aborted;
  };
  if (!roster.length || signal.aborted) return;
  let selfId = await fetchSelfPlayerId();
  if (!selfId && isRateLimited("session") && (await waitForBudget("session"))) {
    selfId = await fetchSelfPlayerId();
  }
  if (!selfId || signal.aborted) return;
  const pending = [...new Set(roster)].filter((id) => id && id !== selfId);
  if (!pending.length) return;
  let useSession = typeof chrome !== "undefined" && !!chrome.runtime?.id;
  // A stalled worker should not block the rest of the roster. Fall back to this tab.
  const lookup = async (pair: EncounterRequest): Promise<EncounterReply | "disabled"> => {
    if (!useSession) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const reply = await Promise.race([
        sendMessage(pair),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 1500);
        }),
      ]);
      if (reply?.ok && reply.data && typeof reply.data === "object") return reply.data;
      if (
        reply &&
        !reply.ok &&
        (reply.error === EXTENSION_DISABLED_ERROR || reply.error === CONTEXT_INVALIDATED_ERROR)
      )
        return "disabled";
      useSession = false;
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const worker = async (viewer: string): Promise<void> => {
    while (pending.length && !signal.aborted) {
      const id = pending.shift();
      if (!id) return;
      const pair = { kind: "lobby_encounters", viewer, other: id } as const;
      const cached = await lookup(pair);
      if (cached === "disabled") return;
      if (cached && "busy" in cached) {
        if (Date.now() >= deadline) return;
        pending.push(id);
        await pause(500, signal);
        continue;
      }
      let rows: HwmMatchRef[] | undefined;
      if (cached && "matches" in cached) {
        rows = cached.matches;
      } else {
        try {
          if (!(await waitForBudget("history"))) return;
          const matches = await fetchLifetimeSharedMatches(viewer, id, signal);
          if (signal.aborted) return;
          if (!matches) {
            if (isRateLimited("history") && Date.now() < deadline) pending.push(id);
            continue;
          }
          rows = buildHwmHistogram(viewer, matches, null, id).get(id)?.matches ?? [];
        } finally {
          // Undefined releases the claim after failure. An empty array confirms no shared games.
          if (cached?.claim) void sendMessage({ ...pair, claim: cached.claim, matches: rows });
        }
      }
      if (signal.aborted || !rows.length) continue;
      const withCount = rows.filter((m) => m.relation === "with").length;
      const summary = hwmSummaryFor(
        viewer,
        id,
        new Map([[id, { matches: rows, withCount, againstCount: rows.length - withCount }]]),
      );
      if (summary) {
        onResult(id, summary);
      }
    }
  };
  await Promise.all([worker(selfId), worker(selfId)]);
}
