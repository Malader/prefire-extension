import { describe, expect, it } from "vitest";
import {
  appendQuickActions,
  renderTeamPatterns,
  type ScoutPlayer,
} from "../../src/content/room/room-overlay";
import type { PlayerMapProfileResponse } from "../../src/shared/api-types";
import type { OverlayShell } from "../../src/content/shared/overlay-shell";

// Regression tests for two removed room-UI elements:
// 1) the dead "save match report" button in the Quick actions card;
// 2) the "have no profile … scout manually" notice row in team patterns.

// happy-dom's TreeWalker(SHOW_TEXT) returns nothing, walk childNodes instead.
function collectText(node: Node): string {
  let out = "";
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) out += child.textContent ?? "";
    else out += collectText(child);
  }
  return out;
}

function profileWithAggression(rate: number): PlayerMapProfileResponse {
  return {
    aggression_profile: { opening_aggression_rate: rate },
  } as unknown as PlayerMapProfileResponse;
}

function player(
  nickname: string,
  status: ScoutPlayer["status"],
  profile: PlayerMapProfileResponse | null,
): ScoutPlayer {
  return {
    player_id: `pid-${nickname}`,
    nickname,
    faction: "faction1",
    status,
    profile,
  };
}

describe("quick actions card", () => {
  it("renders only «Открыть профиль игрока» — no save-report button", () => {
    const side = document.createElement("div");
    appendQuickActions(
      { players: [player("SonnyHayes", "ok", null)], selectedPlayerId: "pid-SonnyHayes" },
      side,
    );

    const actions = side.querySelector<HTMLDivElement>(".quick-actions");
    expect(actions).not.toBeNull();
    expect(actions!.children.length).toBe(1);

    const open = actions!.querySelector("a.btn");
    expect(open).not.toBeNull();
    expect(collectText(open!)).toBe("Открыть профиль игрока");
    expect(open!.getAttribute("href")).toBe("https://www.faceit.com/en/players/SonnyHayes");

    expect(actions!.querySelector("button")).toBeNull();
    expect(collectText(side)).not.toContain("save match report");
  });
});

describe("team patterns card", () => {
  function mountSide(): { shell: OverlayShell; side: HTMLDivElement } {
    const body = document.createElement("div");
    const side = document.createElement("div");
    side.className = "scout-side";
    body.appendChild(side);
    return { shell: { body } as unknown as OverlayShell, side };
  }

  it("renders patterns without a notice row when all players have profiles", () => {
    const { shell, side } = mountSide();
    renderTeamPatterns({
      shell,
      match: null,
      team: "faction1",
      players: [
        player("a", "ok", profileWithAggression(0.6)),
        player("b", "ok", profileWithAggression(0.5)),
      ],
    });

    const host = side.querySelector<HTMLDivElement>(".threat");
    expect(host).not.toBeNull();
    const text = collectText(host!);
    expect(text).toContain(
      "2 из 2 игроков предпочитают агрессивный опенинг, жди раннего контакта",
    );
    expect(text).not.toContain("have no profile");
    expect(text).not.toContain("scout manually");
  });

  it("renders no notice row when some players lack a profile", () => {
    const { shell, side } = mountSide();
    renderTeamPatterns({
      shell,
      match: null,
      team: "faction1",
      players: [
        player("a", "ok", profileWithAggression(0.6)),
        player("b", "ok", profileWithAggression(0.5)),
        player("x", "no_data", null),
      ],
    });

    const text = collectText(side.querySelector<HTMLDivElement>(".threat")!);
    // The rest of the card renders as before.
    expect(text).toContain(
      "2 из 3 игроков предпочитают агрессивный опенинг, жди раннего контакта",
    );
    expect(text).not.toContain("have no profile");
    expect(text).not.toContain("scout manually");
  });

  it("renders no card at all when there are no patterns (no placeholder)", () => {
    const { shell, side } = mountSide();
    renderTeamPatterns({
      shell,
      match: null,
      team: "faction1",
      players: [player("x", "no_data", null), player("y", "loading", null)],
    });

    expect(side.querySelector(".threat")).toBeNull();
    expect(collectText(side)).not.toContain("Профили загружаются");
  });

  it("removes a previously rendered card when patterns disappear", () => {
    const { shell, side } = mountSide();
    const withData = {
      shell,
      match: null,
      team: "faction1" as const,
      players: [
        player("a", "ok", profileWithAggression(0.6)),
        player("b", "ok", profileWithAggression(0.5)),
      ],
    };
    renderTeamPatterns(withData);
    expect(side.querySelector(".threat")).not.toBeNull();

    renderTeamPatterns({ ...withData, players: [player("x", "no_data", null)] });
    expect(side.querySelector(".threat")).toBeNull();
  });
});
