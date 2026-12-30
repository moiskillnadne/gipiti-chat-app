import { describe, expect, it } from "vitest";

import {
  buildExternalSignInStartPath,
  buildLoginResultPath,
} from "@/lib/auth/external-sign-in-paths";
import {
  parseSignInResult,
  serializeSignInResult,
} from "@/lib/auth/sign-in-result-cookie";

describe("external sign-in paths", () => {
  it("builds the start address with and without a return address", () => {
    expect(buildExternalSignInStartPath("vk")).toBe("/api/sign-in/vk/start");
    expect(
      buildExternalSignInStartPath("yandex", { returnTo: "/chat?query=a&b" })
    ).toBe("/api/sign-in/yandex/start?return_to=%2Fchat%3Fquery%3Da%26b");
  });

  it("builds the address of a refusal", () => {
    expect(buildLoginResultPath("cancelled", "vk")).toBe(
      "/login?signin=cancelled&via=vk"
    );
    expect(buildLoginResultPath("cancelled", "vk", "/projects?a=1")).toBe(
      "/login?signin=cancelled&via=vk&callbackUrl=%2Fprojects%3Fa%3D1"
    );
  });
});

describe("sign-in result cookie", () => {
  it("reads back what was written", () => {
    const result = {
      outcome: "success",
      method: "yandex",
      isNewAccount: true,
    } as const;

    expect(parseSignInResult(serializeSignInResult(result))).toEqual(result);
  });

  it.each(["", "success.google.new", "hacked.vk.new", "success.vk.maybe"])(
    "refuses %s",
    (value) => {
      expect(parseSignInResult(value)).toBeNull();
    }
  );
});
