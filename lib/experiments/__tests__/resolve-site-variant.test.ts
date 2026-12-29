import { describe, expect, it, vi } from "vitest";
import {
  needsSiteFlag,
  resolveSiteVariant,
  type SiteRequest,
} from "@/lib/experiments/resolve-site-variant";
import {
  isForcedExposure,
  readFallbackReason,
} from "@/lib/experiments/site-experiment";

// Which pages are ready changes as sections land; the rules do not.
vi.mock("@/lib/experiments/ready-site-pages", () => ({
  READY_SITE_PAGES: ["/", "/models/[slug]", "/login"],
}));

const request = (overrides: Partial<SiteRequest> = {}): SiteRequest => ({
  path: "/",
  landingQuery: null,
  previewCookie: undefined,
  hasSession: false,
  isPageLoad: true,
  postedFrom: undefined,
  rememberedVariant: undefined,
  ...overrides,
});

const nothing = {
  variant: null,
  isForced: false,
  cookie: null,
  redirect: null,
  fallbackMark: null,
  answer: null,
};

describe("resolveSiteVariant", () => {
  it.each([
    ["answers new", "new", "new", "clear"],
    ["answers old", "old", "old", "clear"],
    ["fails", "failed", "old", "flag_failed"],
    ["is not asked", null, "old", "not_asked"],
  ] as const)(
    "splits by the flag that %s",
    (_label, flagResult, variant, fallbackMark) => {
      // Act
      const decision = resolveSiteVariant({ ...request(), flagResult });

      // Assert
      const answer = fallbackMark === "clear" ? variant : null;
      expect(decision).toEqual({
        ...nothing,
        variant,
        fallbackMark,
        answer,
      });
    }
  );

  it.each(["new", "old"] as const)(
    "repeats the remembered %s on a failed read, without a mark",
    (rememberedVariant) => {
      // Act
      const decision = resolveSiteVariant({
        ...request({ rememberedVariant }),
        flagResult: "failed",
      });

      // Assert
      expect(decision).toEqual({
        ...nothing,
        variant: rememberedVariant,
        fallbackMark: "clear",
      });
    }
  );

  it.each([
    ["an answer of the flag", "old", "old", "old"],
    ["not asking", null, "old", null],
  ] as const)(
    "lets %s override what is remembered",
    (_label, flagResult, variant, answer) => {
      // Act
      const decision = resolveSiteVariant({
        ...request({ rememberedVariant: "new" }),
        flagResult,
      });

      // Assert
      expect(decision).toMatchObject({ variant, answer });
    }
  );

  it.each(["new", "old"] as const)(
    "starts a preview of the %s page and redirects",
    (value) => {
      // Act
      const decision = resolveSiteVariant({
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
    const decision = resolveSiteVariant({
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
      const decision = resolveSiteVariant({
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

  it("sends a signed-in preview to the chat unless the page is loaded", () => {
    // Act
    const decision = resolveSiteVariant({
      ...request({
        previewCookie: "new",
        hasSession: true,
        isPageLoad: false,
      }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({ ...nothing, redirect: "/chat" });
  });

  it("keeps an anonymous preview on a client-side navigation", () => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ previewCookie: "new", isPageLoad: false }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({ ...nothing, variant: "new", isForced: true });
  });

  it("sends a signed-in visitor to the chat", () => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ hasSession: true }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual({ ...nothing, redirect: "/chat" });
  });

  it("ignores a query value and a cookie it does not know", () => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ landingQuery: "v3", previewCookie: "yes" }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual({
      ...nothing,
      variant: "new",
      fallbackMark: "clear",
      answer: "new",
    });
  });

  it.each([
    ["/site-v2", "/"],
    ["/site-v2/models/gpt-6", "/models/gpt-6"],
    ["/site-v2/not-a-page", "/not-a-page"],
  ])("redirects %s to its public address", (path, redirect) => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ path }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({ ...nothing, redirect });
  });

  it.each(["/models/gpt-6", "/login"])("splits %s as it does `/`", (path) => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ path }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual({
      ...nothing,
      variant: "new",
      fallbackMark: "clear",
      answer: "new",
    });
  });

  it("previews a page with a signed-in cookie on a client navigation", () => {
    // Act
    const decision = resolveSiteVariant({
      ...request({
        path: "/models/gpt-6",
        previewCookie: "new",
        hasSession: true,
        isPageLoad: false,
      }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({ ...nothing, variant: "new", isForced: true });
  });

  it("starts a preview on a page that is not ready, and stays on it", () => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ path: "/blog", landingQuery: "new" }),
      flagResult: null,
    });

    // Assert
    expect(decision).toEqual({
      ...nothing,
      cookie: { action: "set", value: "new" },
      redirect: "/blog",
    });
  });

  it.each([
    ["a page that is not ready", "/blog"],
    ["the blog preview", "/blog/preview"],
    ["the purchase page", "/manage-subscription"],
    ["an invite link", "/i/abc"],
    ["an unknown address", "/nothing/here"],
  ])("decides nothing for %s", (_label, path) => {
    // Act
    const decision = resolveSiteVariant({
      ...request({ path, previewCookie: "new" }),
      flagResult: "new",
    });

    // Assert
    expect(decision).toEqual(nothing);
  });
});

describe("a posted form", () => {
  it.each([
    ["new", "old"],
    ["old", "new"],
  ] as const)(
    "is answered by the %s page it came from, whatever else says",
    (postedFrom, other) => {
      // Arrange
      const posted = request({
        path: "/login",
        postedFrom,
        previewCookie: other,
      });

      // Act
      const decision = resolveSiteVariant({ ...posted, flagResult: "failed" });

      // Assert
      expect(decision).toEqual({ ...nothing, variant: postedFrom });
      expect(needsSiteFlag({ ...posted, previewCookie: undefined })).toBe(
        false
      );
    }
  );

  it("is split as a page is, when nothing remembers it", () => {
    expect(needsSiteFlag(request({ path: "/login" }))).toBe(true);
  });
});

describe("needsSiteFlag", () => {
  it.each([
    ["an anonymous visitor of `/`", {}, true],
    ["a signed-in visitor of `/`", { hasSession: true }, false],
    ["a signed-in visitor of a page", { path: "/login" }, true],
    ["a preview cookie", { previewCookie: "old" }, false],
    ["a preview command", { landingQuery: "auto" }, false],
    ["a page that is not ready", { path: "/blog" }, false],
  ])("answers for %s", (_label, overrides, expected) => {
    expect(needsSiteFlag(request(overrides))).toBe(expected);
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

describe("readFallbackReason", () => {
  it.each([
    ["gipiti_landing_fallback=flag_failed", "old", "flag_failed"],
    ["a=1; gipiti_landing_fallback=not_asked", "old", "not_asked"],
    ["gipiti_landing_fallback=other", "old", null],
    ["gipiti_landing_fallback=not_asked", "new", null],
    ["gipiti_landing_forced=1; gipiti_landing_fallback=not_asked", "old", null],
  ] as const)("reads %s on the %s page", (cookieString, variant, reason) => {
    expect(readFallbackReason(cookieString, variant)).toBe(reason);
  });
});
