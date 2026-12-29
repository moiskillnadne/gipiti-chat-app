import { describe, expect, it } from "vitest";

import { parseReturnNotice } from "../return-notice";

describe("parseReturnNotice", () => {
  it("reads a connected service", () => {
    expect(parseReturnNotice({ linked: "vk" })).toEqual({
      kind: "linked",
      provider: "vk",
    });
  });

  it("reads a refusal with its service", () => {
    expect(parseReturnNotice({ failed: "taken", via: "yandex" })).toEqual({
      kind: "failed",
      code: "taken",
      provider: "yandex",
    });
  });

  it.each([
    {},
    { linked: "mail" },
    { linked: ["vk", "yandex"] },
    { failed: "taken" },
    { failed: "boom", via: "vk" },
  ])("says nothing for %o", (params) => {
    expect(parseReturnNotice(params)).toBeNull();
  });
});
