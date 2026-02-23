import { describe, expect, it } from "vitest";
import { isDriveSpaceLow } from "@/lib/storage";

describe("isDriveSpaceLow", () => {
  it("flags below 100MB", () => {
    expect(isDriveSpaceLow(99 * 1024 * 1024)).toBe(true);
  });

  it("allows 100MB or more", () => {
    expect(isDriveSpaceLow(100 * 1024 * 1024)).toBe(false);
    expect(isDriveSpaceLow(500 * 1024 * 1024)).toBe(false);
  });
});
