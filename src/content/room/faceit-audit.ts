// A DOM "contract" audit for the FACEIT match room. It runs the EXACT selectors
// and scrapers the room overlay depends on against a root (the live document or
// a committed snapshot) and reports, per check, whether the contract still
// holds. This is the fast way to catch FACEIT shipping markup that breaks our
// selectors: the moment a check goes red, we know which dependency moved.
//
// Two consumers:
//   - tests/unit/faceit-room-contract.test.ts runs it against a REAL captured
//     snapshot, so a FACEIT redesign fails CI loudly and names the dead check;
//   - the dev console (window.__prefireDomAudit(), wired in room/index.ts) gives
//     a live red/green readout on an actual room page.
//
// Pure: no timers, no network, no chrome APIs, just DOM in, report out.

import { FACEIT_NICK_SELECTOR, FACEIT_ROOM_SELECTORS } from "./faceit-selectors";
import { rosterCellForPlayer } from "./room-inline-layer";
import { scrapeRosterEntry, type DomRosterEntry } from "./roster-scrape";

/** Result of one named contract check. */
export interface DomCheck {
  /** Stable id (matches FaceitSelectorSpec.name for selector checks). */
  name: string;
  ok: boolean;
  /** How many we found (rows, resolved nicknames, scraped values, …). */
  found: number;
  /** The minimum `found` needed for `ok`. */
  min: number;
  /** Human-readable description of what this check guards. */
  note: string;
}

export interface FaceitRoomAudit {
  /** True when every check passed, the room contract holds. */
  ok: boolean;
  /** Nicknames discovered in the DOM (via FACEIT_NICK_SELECTOR). */
  nicknames: string[];
  /** Scrape result per resolved nickname. */
  entries: Record<string, DomRosterEntry>;
  checks: DomCheck[];
}

function nicknamesIn(root: ParentNode): string[] {
  // De-duplicate (preserving order) so the per-row counts stay exact even if a
  // nickname text node appears twice, both copies would resolve to the same row.
  const seen = new Set<string>();
  const out: string[] = [];
  for (const el of Array.from(root.querySelectorAll(FACEIT_NICK_SELECTOR))) {
    const nick = (el.textContent ?? "").trim();
    if (nick && !seen.has(nick)) {
      seen.add(nick);
      out.push(nick);
    }
  }
  return out;
}

/**
 * Audit the FACEIT room DOM under `root` against the selector + scrape contract.
 * Defaults to the live `document`; tests pass a parsed snapshot.
 */
export function auditFaceitRoom(root: ParentNode = document): FaceitRoomAudit {
  const checks: DomCheck[] = [];

  // 1) Raw selector presence, the binders can't find rows/nicknames at all if
  //    these go to zero.
  for (const spec of FACEIT_ROOM_SELECTORS) {
    const found = root.querySelectorAll(spec.selector).length;
    checks.push({ name: spec.name, ok: found >= spec.min, found, min: spec.min, note: spec.description });
  }

  // 2) End-to-end: every nickname must resolve to its row, and the row must
  //    yield the data the overlay needs. Avatar is best-effort per player
  //    (default avatars render an icon, not an <img>), but ELO and level should
  //    come back for EVERY resolved row, a wholesale miss means the scrape
  //    shape moved (exactly the silent regression we want to catch).
  const nicknames = nicknamesIn(root);
  const entries: Record<string, DomRosterEntry> = {};
  let resolved = 0;
  let withAvatar = 0;
  let withElo = 0;
  let withLevel = 0;
  for (const nick of nicknames) {
    const row = rosterCellForPlayer({ nickname: nick }, root);
    if (!row) continue;
    resolved++;
    const entry = scrapeRosterEntry(row, nick);
    entries[nick] = entry;
    if (entry.avatar) withAvatar++;
    if (entry.elo != null) withElo++;
    if (entry.level != null) withLevel++;
  }

  const n = nicknames.length;
  checks.push({
    name: "row-binding",
    ok: n > 0 && resolved === n,
    found: resolved,
    min: n,
    note: "Every nickname resolves to its roster row.",
  });
  checks.push({
    name: "scrape-elo",
    ok: resolved > 0 && withElo === resolved,
    found: withElo,
    min: resolved,
    note: "ELO scraped for every resolved row.",
  });
  checks.push({
    name: "scrape-level",
    ok: resolved > 0 && withLevel === resolved,
    found: withLevel,
    min: resolved,
    note: "Level scraped for every resolved row.",
  });
  checks.push({
    name: "scrape-avatar",
    ok: withAvatar >= 1,
    found: withAvatar,
    min: 1,
    note: "Avatar scraped for at least one row.",
  });

  return { ok: checks.every((c) => c.ok), nicknames, entries, checks };
}

/** One-line-per-check text report, handy for console output / CI logs. */
export function formatAudit(audit: FaceitRoomAudit): string {
  const lines = audit.checks.map(
    (c) => `${c.ok ? "PASS" : "FAIL"}  ${c.name.padEnd(13)} ${c.found}/${c.min}  ${c.note}`,
  );
  lines.unshift(`FACEIT room DOM contract: ${audit.ok ? "OK" : "BROKEN"} (${audit.nicknames.length} players)`);
  return lines.join("\n");
}
