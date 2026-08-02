import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountProfileChip } from "../../src/content/profile/profile-chip";
import { PROFILE_CHIP_HOST_ID } from "../../src/content/shared/injected-attrs";

// «Default state: Mini-chip» (options → profileDefaultState:"chip"): instead
// of auto-opening the full sidebar, the profile page gets a compact branded
// chip; clicking it expands into the full overlay (profile/index.ts wires
// onExpand to the normal openPanel path).

describe("profile mini-chip", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts a shadow-DOM chip host with the registered id and the brand lockup", () => {
    const chip = mountProfileChip("Nomad", { onExpand: vi.fn() });
    const host = document.getElementById(PROFILE_CHIP_HOST_ID);
    expect(host).not.toBeNull();
    expect(chip.host).toBe(host);
    expect(host!.shadowRoot).not.toBeNull();
    const btn = host!.shadowRoot!.querySelector("button");
    expect(btn).not.toBeNull();

    // The shared Prefire lockup (mark svg + PRE/FIRE wordmark) from
    // content/shared/brand.ts, not a generic copy.
    const mark = btn!.querySelector(".brand svg");
    expect(mark).not.toBeNull();
    expect(mark!.innerHTML).toContain("pf-clip-profile-chip");
    const word = btn!.querySelector(".pf-word");
    expect(word).not.toBeNull();
    expect(word!.querySelector(".pf-pre")!.textContent).toBe("PRE");
    expect(word!.querySelector(".pf-fire")!.textContent).toBe("FIRE");

    // The nickname is shown via textContent (never innerHTML), URL-derived.
    expect(btn!.textContent).toContain("Nomad");
  });

  it("clicking the chip fires onExpand exactly once per click", () => {
    const onExpand = vi.fn();
    const chip = mountProfileChip("Nomad", { onExpand });
    const btn = chip.host.shadowRoot!.querySelector("button")!;
    btn.click();
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("destroy removes the host; remount is idempotent (single host)", () => {
    const first = mountProfileChip("Nomad", { onExpand: vi.fn() });
    mountProfileChip("Nomad", { onExpand: vi.fn() });
    expect(document.querySelectorAll(`#${PROFILE_CHIP_HOST_ID}`)).toHaveLength(1);
    expect(document.body.contains(first.host)).toBe(false); // replaced

    const second = document.getElementById(PROFILE_CHIP_HOST_ID)!;
    mountProfileChip("Other", { onExpand: vi.fn() });
    expect(document.body.contains(second)).toBe(false);

    const third = mountProfileChip("Third", { onExpand: vi.fn() });
    third.destroy();
    expect(document.getElementById(PROFILE_CHIP_HOST_ID)).toBeNull();
  });
});
