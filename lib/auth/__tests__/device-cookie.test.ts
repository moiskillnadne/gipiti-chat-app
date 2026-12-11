import { describe, expect, it } from "vitest";
import { parseDeviceId } from "@/lib/auth/device-cookie";

describe("parseDeviceId", () => {
  it("accepts a lower-case UUID", () => {
    const id = "3f2b8c1e-5d4a-4c6b-9e1f-0a1b2c3d4e5f";
    expect(parseDeviceId(id)).toBe(id);
  });

  it.each([
    undefined,
    "",
    "3F2B8C1E-5D4A-4C6B-9E1F-0A1B2C3D4E5F",
    "utm_source=x",
    "3f2b8c1e-5d4a-4c6b-9e1f-0a1b2c3d4e5f ",
  ])("rejects %s", (value) => {
    expect(parseDeviceId(value)).toBeNull();
  });
});
