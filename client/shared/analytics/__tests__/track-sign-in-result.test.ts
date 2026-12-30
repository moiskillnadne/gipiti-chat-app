import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { track } from "@/client/shared/analytics/analytics";
import { trackSignInResult } from "@/client/shared/analytics/track-sign-in-result";

vi.mock("@/client/shared/analytics/analytics", () => ({ track: vi.fn() }));

/** `document.cookie` as far as this code uses it. */
const jar = { value: "", written: [] as string[] };

describe("trackSignInResult", () => {
  beforeEach(() => {
    jar.written = [];
    vi.stubGlobal("document", {
      get cookie() {
        return jar.value;
      },
      set cookie(next: string) {
        jar.written.push(next);
        jar.value = "";
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.mocked(track).mockReset();
  });

  it.each([
    ["success.vk.new", "signup_completed", { method: "vk" }],
    ["success.yandex.known", "login_completed", { method: "yandex" }],
    [
      "unavailable.vk.known",
      "signup_failed",
      { reason: "unavailable", method: "vk" },
    ],
  ])("reports %s once", (value, name, props) => {
    // Arrange
    jar.value = `other=1; gipiti_signin_result=${value}`;

    // Act
    trackSignInResult();
    trackSignInResult();

    // Assert
    expect(track).toHaveBeenCalledExactlyOnceWith(name, props);
    expect(jar.written).toEqual(["gipiti_signin_result=; Max-Age=0; Path=/"]);
  });

  it("reports nothing for a cancel at the service", () => {
    // Arrange
    jar.value = "gipiti_signin_result=cancelled.vk.known";

    // Act
    trackSignInResult();

    // Assert
    expect(track).not.toHaveBeenCalled();
    expect(jar.written).toHaveLength(1);
  });

  it("deletes a value it cannot read and reports nothing", () => {
    // Arrange
    jar.value = "gipiti_signin_result=success.google.new";

    // Act
    trackSignInResult();

    // Assert
    expect(track).not.toHaveBeenCalled();
    expect(jar.written).toHaveLength(1);
  });
});
