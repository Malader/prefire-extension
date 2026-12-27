import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizePositionMapMessages,
  patchMapMessages,
  PICKER_MESSAGE_MAX,
} from "../src/shared/picker-maps.ts";

test("edits from two settings windows keep messages for other maps", () => {
  const initial = { de_mirage: "Mid", de_nuke: "Ramp" };
  const fromPopup = patchMapMessages(initial, { de_mirage: "  Palace  " });
  const fromDrawer = patchMapMessages(fromPopup, { de_inferno: "B" });
  assert.deepEqual(fromDrawer, { de_mirage: "Palace", de_nuke: "Ramp", de_inferno: "B" });
  assert.deepEqual(initial, { de_mirage: "Mid", de_nuke: "Ramp" });
});

test("clearing a field deletes only its canonical map key", () => {
  const saved = normalizePositionMapMessages({ "Dust II": "Long", Mirage: "B", Nuke: "Outside" });
  assert.deepEqual(patchMapMessages(saved, { "DUST 2": " ", de_mirage: "" }), { de_nuke: "Outside" });
  assert.deepEqual(patchMapMessages(saved, {}), saved);
});

test("invalid map names and values cannot replace saved messages", () => {
  const saved = { de_nuke: "B" };
  const updated = patchMapMessages(saved, {
    constructor: "A",
    unknown: "B",
    de_nuke: null,
    "de-inferno": "x".repeat(PICKER_MESSAGE_MAX + 1),
  });
  assert.deepEqual(updated, { ...saved, de_inferno: "x".repeat(PICKER_MESSAGE_MAX) });
});
