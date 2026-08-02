import { describe, expect, it } from "vitest";
import {
  INLINE_ATTR,
  REPLAY_PANEL_ATTR,
  AUTOACCEPT_ATTR,
  LAUNCHER_ID,
  LAUNCHER_STYLE_ID,
  SETTINGS_HOST_ID,
  OVERLAY_HOST_ID,
  INJECTED_ATTR_SELECTOR_LIST,
  INJECTED_HOST_ID_SELECTOR_LIST,
  INJECTED_NODE_SELECTOR_LIST,
} from "../../src/content/shared/injected-attrs";

// Type-level pins (checked by `tsc --noEmit`): the hand-written `.d.ts` literal
// types must stay the canonical names. If the `.d.ts` drifts from the `.js`
// values, these `satisfies` checks stop compiling. The runtime `.toBe` checks
// below pin the `.js` values themselves, together they guard both files of the
// `.js` + `.d.ts` pair against the very "duplicated literal" drift this registry
// exists to remove. (A bare `expect(...).toBe(...)` does NOT constrain the type,
// so the `satisfies` lines are what actually cover the `.d.ts` direction.)
INLINE_ATTR satisfies "data-prefire-inline";
REPLAY_PANEL_ATTR satisfies "data-prefire-replay-panel";
AUTOACCEPT_ATTR satisfies "data-prefire-autoaccept";
LAUNCHER_ID satisfies "prefire-rail-launcher";
LAUNCHER_STYLE_ID satisfies "prefire-rail-style";
SETTINGS_HOST_ID satisfies "prefire-settings-host";
OVERLAY_HOST_ID satisfies "prefire-overlay-host";

describe("injected-attrs registry (canonical injected-node markers)", () => {
  it("uses the canonical prefire-prefixed names", () => {
    expect(INLINE_ATTR).toBe("data-prefire-inline");
    expect(REPLAY_PANEL_ATTR).toBe("data-prefire-replay-panel");
    expect(AUTOACCEPT_ATTR).toBe("data-prefire-autoaccept");
    expect(LAUNCHER_ID).toBe("prefire-rail-launcher");
    expect(LAUNCHER_STYLE_ID).toBe("prefire-rail-style");
    expect(SETTINGS_HOST_ID).toBe("prefire-settings-host");
    expect(OVERLAY_HOST_ID).toBe("prefire-overlay-host");
  });

  it("attr selector list covers current + legacy markers (sanitizer tolerance)", () => {
    // Sanitizers compose this list; it must keep stripping the legacy
    // `data-cshelp-*` markers older shipped builds emitted.
    expect(INJECTED_ATTR_SELECTOR_LIST).toEqual(
      expect.arrayContaining([
        `[${INLINE_ATTR}]`,
        `[${REPLAY_PANEL_ATTR}]`,
        "[data-cshelp-inline]",
        "[data-cshelp-replay-panel]",
      ]),
    );
  });

  it("node selector list is the union of data-markers and host ids", () => {
    expect(INJECTED_HOST_ID_SELECTOR_LIST).toEqual(
      expect.arrayContaining([
        `#${LAUNCHER_ID}`,
        `#${LAUNCHER_STYLE_ID}`,
        `#${SETTINGS_HOST_ID}`,
        `#${OVERLAY_HOST_ID}`,
      ]),
    );
    // The combined list the sanitizers strip is EXACTLY data-marker selectors
    // followed by host ids, nothing extra slips in.
    expect(INJECTED_NODE_SELECTOR_LIST).toEqual([
      ...INJECTED_ATTR_SELECTOR_LIST,
      ...INJECTED_HOST_ID_SELECTOR_LIST,
    ]);
  });
});
