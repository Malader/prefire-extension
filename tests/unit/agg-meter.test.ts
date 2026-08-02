import { describe, expect, it } from "vitest";
import { aggMeterHtml, updateAggMeter } from "../../src/render/agg-meter";

describe("aggMeterHtml", () => {
  it("renders a finite value as a clamped percentage", () => {
    const html = aggMeterHtml(0.42);
    expect(html).toContain("--agg:0.42");
    expect(html).toContain("42%");
  });

  it("treats NaN as no-data (no --agg:NaN, no NaN%)", () => {
    const html = aggMeterHtml(NaN);
    expect(html).not.toContain("NaN");
    expect(html).toContain("--agg:0");
    expect(html).toContain('data-band="none"');
    expect(html).toContain("—");
  });

  it("clamps out-of-range values to [0,1] for the CSS variable", () => {
    expect(aggMeterHtml(1.5)).toContain("--agg:1");
    expect(aggMeterHtml(-0.3)).toContain("--agg:0");
  });

  it("renders null as no-data", () => {
    const html = aggMeterHtml(null);
    expect(html).toContain("--agg:0");
    expect(html).toContain('data-band="none"');
  });
});

describe("updateAggMeter", () => {
  it("never writes --agg:NaN on a non-finite update", () => {
    const host = document.createElement("div");
    host.innerHTML = aggMeterHtml(0.5);
    updateAggMeter(host, NaN);
    const meter = host.querySelector<HTMLElement>(".agg-meter")!;
    expect(meter.style.getPropertyValue("--agg")).toBe("0");
    expect(meter.dataset.band).toBe("none");
    expect(meter.querySelector(".agg-meter__val")?.textContent).toBe("—");
  });

  it("clamps a >1 update to 1", () => {
    const host = document.createElement("div");
    host.innerHTML = aggMeterHtml(0.5);
    updateAggMeter(host, 2);
    const meter = host.querySelector<HTMLElement>(".agg-meter")!;
    expect(meter.style.getPropertyValue("--agg")).toBe("1");
  });
});
