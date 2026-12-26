import { describe, expect, it } from "vitest";

import { buildAccountAddress } from "../build-account-address";

describe("buildAccountAddress", () => {
  it("returns the bare path when there is no query", () => {
    expect(buildAccountAddress("/account", {})).toBe("/account");
  });

  it("keeps every parameter, repeated and empty ones included", () => {
    const address = buildAccountAddress("/account/spending", {
      source: "api",
      tag: ["a", "b"],
      empty: "",
      missing: undefined,
    });

    expect(address).toBe("/account/spending?source=api&tag=a&tag=b&empty=");
  });

  it("encodes values so they cannot add parameters or change the path", () => {
    const address = buildAccountAddress("/account", {
      next: "/a?b=1&c=2#d",
    });

    expect(address).toBe("/account?next=%2Fa%3Fb%3D1%26c%3D2%23d");
  });
});
