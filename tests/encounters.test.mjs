import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { lobbyEncounters } from "../src/background/hwm-session.ts";

function pair() {
  return { kind: "lobby_encounters", viewer: randomUUID(), other: randomUUID() };
}

test.before(() => {
  const session = new Map();
  globalThis.chrome = {
    storage: {
      session: {
        async get(key) {
          return { [key]: session.get(key) };
        },
        async set(patch) {
          for (const [key, value] of Object.entries(patch)) session.set(key, structuredClone(value));
        },
      },
    },
  };
});

test.after(() => {
  delete globalThis.chrome;
});

test("two tabs opening the same roster share a single lookup", async () => {
  const players = pair();
  const first = await lobbyEncounters(players);
  assert.ok(first.claim);
  assert.deepEqual(await lobbyEncounters(players), { busy: true });

  await lobbyEncounters({ ...players, claim: first.claim, matches: [] });
  assert.deepEqual(await lobbyEncounters(players), { matches: [] });
});

test("a failed lookup releases the pair without caching a negative result", async () => {
  const players = pair();
  const first = await lobbyEncounters(players);
  await lobbyEncounters({ ...players, claim: first.claim });
  const retry = await lobbyEncounters(players);
  assert.ok(retry.claim);
  assert.notEqual(retry.claim, first.claim);

  await lobbyEncounters({ ...players, claim: first.claim, matches: [] });
  assert.deepEqual(await lobbyEncounters(players), { busy: true });
});

test("session storage accepts only the fields needed to display a shared match", async () => {
  const players = pair();
  const { claim } = await lobbyEncounters(players);
  const match = { matchId: randomUUID(), map: "Mirage", relation: "with", endTime: "" };
  await lobbyEncounters({ ...players, claim, matches: [{ ...match, roster: [] }] });

  const retry = await lobbyEncounters(players);
  assert.ok(retry.claim);
  await lobbyEncounters({ ...players, claim: retry.claim, matches: [match] });
  assert.deepEqual(await lobbyEncounters(players), { matches: [match] });
});
