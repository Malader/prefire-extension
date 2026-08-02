import { describe, expect, it } from "vitest";
import {
  readProfilePresentation,
  profileProgressLine,
  pendingPlaceholderText,
} from "../../src/shared/profile-status";
import type { PlayerMapProfileResponse } from "../../src/shared/api-types";

function profile(over: Partial<PlayerMapProfileResponse>): PlayerMapProfileResponse {
  return {
    profile_status: "ready",
    pending_matches: 0,
    matches_used: 12,
    window_size: 30,
    ...over,
  } as PlayerMapProfileResponse;
}

describe("readProfilePresentation", () => {
  it("classifies a ready profile", () => {
    const pres = readProfilePresentation(profile({ profile_status: "ready", matches_used: 12 }));
    expect(pres.status).toBe("ready");
    expect(pres.hasFeatures).toBe(true);
  });

  it("building WITH a small sample has features to draw", () => {
    const pres = readProfilePresentation(
      profile({ profile_status: "building", matches_used: 3, pending_matches: 2 }),
    );
    expect(pres.status).toBe("building");
    expect(pres.hasFeatures).toBe(true);
    expect(pres.pending).toBe(2);
  });

  it("building with NO sample yet has nothing to draw", () => {
    const pres = readProfilePresentation(
      profile({ profile_status: "building", matches_used: 0, pending_matches: 4 }),
    );
    expect(pres.status).toBe("building");
    expect(pres.hasFeatures).toBe(false);
    expect(pres.pending).toBe(4);
  });

  it("empty (and opt-out) normalises null pending to 0", () => {
    const pres = readProfilePresentation(
      profile({ profile_status: "empty", matches_used: 0, pending_matches: null }),
    );
    expect(pres.status).toBe("empty");
    expect(pres.hasFeatures).toBe(false);
    expect(pres.pending).toBe(0);
  });

  it("falls back to matches_used when profile_status is absent (demo/older backend)", () => {
    expect(readProfilePresentation({ matches_used: 8 } as PlayerMapProfileResponse).status).toBe(
      "ready",
    );
    expect(readProfilePresentation({ matches_used: 2 } as PlayerMapProfileResponse).status).toBe(
      "building",
    );
    expect(readProfilePresentation({ matches_used: 0 } as PlayerMapProfileResponse).status).toBe(
      "empty",
    );
  });
});

describe("profileProgressLine", () => {
  it("building shows the N из M line and appends pending", () => {
    const line = profileProgressLine(
      readProfilePresentation(
        profile({ profile_status: "building", matches_used: 3, window_size: 30, pending_matches: 2 }),
      ),
    );
    expect(line).toBe("Профиль: 3 из 30 матчей · ещё 2 матча в обработке");
  });

  it("building with no pending omits the '· ещё' tail", () => {
    const line = profileProgressLine(
      readProfilePresentation(
        profile({ profile_status: "building", matches_used: 4, window_size: 30, pending_matches: 0 }),
      ),
    );
    expect(line).toBe("Профиль: 4 из 30 матчей");
  });

  it("ready surfaces pending only when > 0", () => {
    expect(
      profileProgressLine(
        readProfilePresentation(profile({ profile_status: "ready", pending_matches: 5 })),
      ),
    ).toBe("ещё 5 матчей в обработке");
    expect(
      profileProgressLine(
        readProfilePresentation(profile({ profile_status: "ready", pending_matches: 0 })),
      ),
    ).toBeNull();
  });
});

describe("pendingPlaceholderText", () => {
  it("pluralises матч correctly", () => {
    expect(pendingPlaceholderText(1)).toBe("ещё 1 матч в обработке");
    expect(pendingPlaceholderText(2)).toBe("ещё 2 матча в обработке");
    expect(pendingPlaceholderText(5)).toBe("ещё 5 матчей в обработке");
    expect(pendingPlaceholderText(11)).toBe("ещё 11 матчей в обработке");
    expect(pendingPlaceholderText(21)).toBe("ещё 21 матч в обработке");
  });
});
