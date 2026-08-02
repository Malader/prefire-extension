import { describe, expect, it } from "vitest";
import { initSentry } from "../../src/shared/sentry";

describe("initSentry", () => {
  it("resolves without throwing when DSN is empty (dormant)", async () => {
    await expect(initSentry("background")).resolves.toBeUndefined();
  });
});
