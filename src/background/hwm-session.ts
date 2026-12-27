import type { EncounterReply, EncounterRequest } from "../shared/messaging";
import type { HwmMatchRef } from "../content/room/have-we-met-ui";

const KEY = "prefire.encounters.v1";
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const MAX_PAIRS = 256;
const MAX_MATCHES = 2048;
const CLAIM_TTL_MS = 30_000;

// A new shared game can invalidate a negative result soon after the first lookup.
const ttl = (count: number) => (count ? 30 : 5) * 60_000;

type Entry = {
  pair: string;
  at: number;
  matches: HwmMatchRef[];
};

interface Claim {
  claim: string;
  until: number;
}

// Results survive a worker restart in session storage. Claims stay in memory
// and expire if the tab holding one disappears before it can reply.
const entries = new Map<string, Entry>();
const pending = new Map<string, Claim>();

let ready: Promise<void> | undefined;
let writes = Promise.resolve();

function validMatches(rows: unknown): rows is HwmMatchRef[] {
  return (
    Array.isArray(rows) &&
    rows.length <= MAX_MATCHES &&
    rows.every(
      (m) =>
        m &&
        Object.keys(m).every((k) => ["matchId", "map", "endTime", "relation", "result"].includes(k)) &&
        typeof m.matchId === "string" &&
        UUID.test(m.matchId.replace(/^1-/, "")) &&
        typeof m.map === "string" &&
        /^[\w -]{0,64}$/.test(m.map) &&
        typeof m.endTime === "string" &&
        /^[\dTZ +:.-]{0,48}$/.test(m.endTime) &&
        (m.relation === "with" || m.relation === "against") &&
        (m.result === undefined || m.result === "win" || m.result === "loss"),
    ) &&
    new Set(rows.map((m) => m.matchId)).size === rows.length
  );
}

function remember(entry: Entry): void {
  entries.set(entry.pair, entry);

  // Bound both the number of pairs and the total size of their match lists.
  let count = 0;
  for (const { matches } of entries.values()) count += matches.length;
  for (const [key, value] of entries) {
    if (entries.size <= MAX_PAIRS && count <= MAX_MATCHES) break;
    count -= value.matches.length;
    entries.delete(key);
  }
}

async function restore(): Promise<void> {
  const saved = (await chrome.storage.session.get(KEY))[KEY];
  if (!Array.isArray(saved)) return;
  for (const item of saved.slice(-MAX_PAIRS)) {
    if (typeof item?.pair !== "string" || !Number.isFinite(item.at) || !validMatches(item.matches))
      continue;
    const ids: string[] = item.pair.split(":");
    if (ids.length === 2 && ids.every((id) => UUID.test(id)) && item.at <= Date.now()) {
      remember({ pair: item.pair, at: item.at, matches: item.matches });
    }
  }
}

export async function lobbyEncounters(req: EncounterRequest): Promise<EncounterReply> {
  const { viewer, other, claim, matches } = req;
  if (
    typeof viewer !== "string" ||
    typeof other !== "string" ||
    !UUID.test(viewer) ||
    !UUID.test(other) ||
    viewer === other
  )
    return null;
  try {
    await (ready ??= restore());
  } catch {
    ready = undefined;
    return null;
  }
  const now = Date.now();
  for (const [key, item] of entries) if (now - item.at >= ttl(item.matches.length)) entries.delete(key);
  for (const [key, task] of pending) if (task.until <= now) pending.delete(key);
  const pair = viewer + ":" + other;
  const owner = pending.get(pair);
  if (claim === undefined) {
    const hit = entries.get(pair);
    if (hit) return { matches: hit.matches };
    if (owner) return { busy: true };
    if (pending.size >= MAX_PAIRS) return null;
    const token = crypto.randomUUID();
    pending.set(pair, { claim: token, until: now + CLAIM_TTL_MS });
    return { claim: token };
  }
  // A slow tab must not overwrite a newer result after its claim expires.
  if (!owner || owner.claim !== claim) return null;
  pending.delete(pair);
  if (!validMatches(matches)) return null;
  remember({ pair, at: now, matches });
  writes = writes
    .then(() => chrome.storage.session.set({ [KEY]: [...entries.values()] }))
    .catch(() => {});
  await writes;
  return null;
}
