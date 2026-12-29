import { describe, expect, it } from "vitest";
import { isForcedExposure } from "@/lib/experiments/landing-experiment";
import {
  type LandingRequest,
  needsLandingFlag,
  resolveLandingVariant,
} from "@/lib/experiments/resolve-landing-variant";

const request = (overrides: Partial<LandingRequest> = {}): LandingRequest => ({
  path: "/",
  landingQuery: null,
  previewCookie: undefined,
  hasSession: false,
  ...overrides,
});

const nothing = {
  variant: null,
  isForced: false,
  cookie: null,
  redirect: null,
  fallbackMark: null,
};

describe("resolveLandingVariant", () => {
  it.each([
    ["answers new", "new", "new", "clear"],
    ["answers old", "old", "old", "clear"],
    ["fails", "failed", "old", "set"],
    ["is not asked", null, "old", null],
  ] as const)(
    "splits by the flag that %s",
    (_label, flagResult, variant, fallbackMark) => {
      // Act
      const decision = resolveLandingVariant({ ...request(), flagResult });

      // Assert
      expect(decision).toEqual({ ...nothing, variant, fallbackMark });
    }
  );

  it.each(["new", "old"] as const)(
    "starts a preview of the %s page and redirects",
    (value) => {
      // Act
      const decision = resolveLandingVariant({
        ...request({ landingQuery: value, hasSession: true }),
        flagResult: null,
      });

      // Assert
      expect(decision).toEqual({
        ...nothing,
        cookie: { action: "set", value },
        redirect: "/",
      });
    }
  );

  it("ends a preview with `auto`", () => {
    // Act
    const decision = resolveLandingVariant({
      ...request({ landingQuery: "auto", previewCookie: "new" }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({
      ...nothing,
      cookie: { action: "clear" },
      redirect: "/",
    });
  });

  it.each([
    ["new", "old", false],
    ["old", "new", true],
  ] as const)(
    "serves the previewed %s page over the flag and the session",
    (previewCookie, flagResult, hasSession) => {
      // Act
      const decision = resolveLandingVariant({
        ...request({ previewCookie, hasSession }),
        flagResult,
      });

      // Assert
      expect(decision).toEqual({
        ...nothing,
        variant: previewCookie,
        isForced: true,
      });
    }
  );

  it("sends a signed-in visitor to the chat", () => {
    // Act
    const decision = resolveLandingVariant({
      ...request({ hasSession: true }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual({ ...nothing, redirect: "/chat" });
  });

  it("ignores a query value and a cookie it does not know", () => {
    // Act
    const decision = resolveLandingVariant({
      ...request({ landingQuery: "v3", previewCookie: "yes" }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual({
      ...nothing,
      variant: "new",
      fallbackMark: "clear",
    });
  });

  it("redirects the new page's own address to `/`", () => {
    // Act
    const decision = resolveLandingVariant({
      ...request({ path: "/landing-v2" }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({ ...nothing, redirect: "/" });
  });

  it("decides nothing for another path", () => {
    // Act
    const decision = resolveLandingVariant({
      ...request({ path: "/models", landingQuery: "new" }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual(nothing);
  });
});

describe("needsLandingFlag", () => {
  it.each([
    ["an anonymous visitor of `/`", {}, true],
    ["a signed-in visitor", { hasSession: true }, false],
    ["a preview cookie", { previewCookie: "old" }, false],
    ["a preview command", { landingQuery: "auto" }, false],
    ["another path", { path: "/landing-v2" }, false],
  ])("answers for %s", (_label, overrides, expected) => {
    expect(needsLandingFlag(request(overrides))).toBe(expected);
  });
});

describe("isForcedExposure", () => {
  it.each([
    ["a=1; gipiti_landing_forced=1", true],
    ["xgipiti_landing_forced=1", false],
    ["", false],
  ])("reads %s", (cookieString, expected) => {
    expect(isForcedExposure(cookieString)).toBe(expected);
  });
});
