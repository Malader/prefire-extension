// FACEIT is an SPA: entering a room or a profile through the client-side
// router (queue accept → room redirect, clicking into someone's live match,
// profile → room, …) does NOT create a new document, and Chrome only injects
// content scripts at document creation. A script registered with a
// URL-specific match pattern therefore never appears on pages reached by SPA
// navigation, its in-page NavigationWatcher can't help because the script
// itself is missing. Room/profile scripts must be registered site-wide; they
// already gate mounting by URL at runtime (parse*FromUrl → watcher).
//
// Regression guard for the "match is live but no Prefire UI in the room" bug.

import { describe, expect, it } from "vitest";
import manifest from "../../src/manifest";

const SITE_WIDE = "https://www.faceit.com/*";

interface ContentScriptEntry {
  matches?: string[];
  js?: string[];
}

interface ManifestShape {
  content_scripts?: ContentScriptEntry[];
}

// The manifest is exported as a function of the Vite config env (its
// host_permissions are mode-dependent); resolve it as a production build does.
const resolved = (
  typeof manifest === "function"
    ? await (manifest as unknown as (env: { command: string; mode: string }) => unknown)({
        command: "build",
        mode: "production",
      })
    : manifest
) as ManifestShape;

function matchesFor(scriptPath: string): string[] {
  const scripts = resolved.content_scripts ?? [];
  const entry = scripts.find((cs) => (cs.js ?? []).some((p) => p.includes(scriptPath)));
  expect(entry, `manifest content_scripts entry for ${scriptPath}`).toBeDefined();
  return entry?.matches ?? [];
}

describe("content scripts survive FACEIT SPA navigation", () => {
  it("room script is registered site-wide", () => {
    expect(matchesFor("content/room/index.ts")).toContain(SITE_WIDE);
  });

  it("profile script is registered site-wide", () => {
    expect(matchesFor("content/profile/index.ts")).toContain(SITE_WIDE);
  });
});
