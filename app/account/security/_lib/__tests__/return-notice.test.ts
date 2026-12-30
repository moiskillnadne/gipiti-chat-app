import { describe, expect, it } from "vitest";

import { isNoticeConsistent, parseReturnNotice } from "../return-notice";
import type { MethodsView } from "../sign-in-methods";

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

describe("isNoticeConsistent", () => {
  const view = (isConnected: boolean): MethodsView => ({
    isShown: true,
    hasPassword: true,
    note: null,
    services: [
      {
        provider: "vk",
        isConnected,
        email: null,
        isLastMethod: false,
        isAvailable: true,
      },
    ],
  });

  it.each([
    [{ linked: "vk" }, true, true],
    [{ linked: "vk" }, false, false],
    [{ failed: "already_connected", via: "vk" }, true, true],
    [{ failed: "already_connected", via: "vk" }, false, false],
    [{ failed: "taken", via: "vk" }, false, true],
    [{ failed: "cancelled", via: "vk" }, false, true],
    [{ failed: "taken", via: "yandex" }, false, false],
    [{ failed: "unavailable", via: "yandex" }, false, true],
    [{ failed: "expired", via: "vk" }, true, false],
    [{ failed: "expired", via: "vk" }, false, true],
    // No row for the service.
    [{ failed: "expired", via: "yandex" }, true, true],
  ])("%o with connected %s", (params, isConnected, expected) => {
    const notice = parseReturnNotice(params);

    expect(notice && isNoticeConsistent(notice, view(isConnected))).toBe(
      expected
    );
  });

  it("says that the time ran out while the list is unread", () => {
    expect(
      isNoticeConsistent(
        { kind: "failed", code: "expired", provider: "vk" },
        null
      )
    ).toBe(true);
  });

  it("says only that the service failed while the list is unread", () => {
    expect(
      isNoticeConsistent(
        { kind: "failed", code: "taken", provider: "vk" },
        null
      )
    ).toBe(false);
  });
});
