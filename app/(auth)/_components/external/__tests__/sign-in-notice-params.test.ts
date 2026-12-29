import { describe, expect, it } from "vitest";

import { parseSignInNotice } from "@/app/(auth)/_components/external/sign-in-notice-params";

describe("parseSignInNotice", () => {
  it.each([
    ["cancelled", "vk", { code: "cancelled", provider: "vk" }],
    ["unavailable", "yandex", { code: "unavailable", provider: "yandex" }],
    ["expired", undefined, { code: "expired", provider: null }],
  ])("reads %s via %s", (signin, via, notice) => {
    expect(parseSignInNotice(signin, via)).toEqual(notice);
  });

  it.each([
    [undefined, "vk"],
    ["nonsense", "vk"],
    ["cancelled", undefined],
    ["cancelled", "google"],
    ["cancelled", "toString"],
    [["cancelled", "expired"], "vk"],
  ])("shows nothing for %s via %s", (signin, via) => {
    expect(parseSignInNotice(signin, via)).toBeNull();
  });
});
