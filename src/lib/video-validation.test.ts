import { describe, expect, it } from "vitest";
import { isWithinDurationLimit } from "@/lib/video-validation";

describe("isWithinDurationLimit", () => {
  it("accepts values in range", () => {
    expect(isWithinDurationLimit(1)).toBe(true);
    expect(isWithinDurationLimit(600)).toBe(true);
  });

  it("rejects values out of range", () => {
    expect(isWithinDurationLimit(0)).toBe(false);
    expect(isWithinDurationLimit(601)).toBe(false);
  });
});
