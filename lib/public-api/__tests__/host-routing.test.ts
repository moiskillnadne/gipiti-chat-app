import { pathToRegexp } from "next/dist/compiled/path-to-regexp";
import { describe, expect, it } from "vitest";

import {
  MAIN_SITE_URL,
  PUBLIC_API_HOST,
  publicApiHostRedirects,
  publicApiHostRewrites,
} from "../host-routing";

const [redirect] = publicApiHostRedirects();
const redirectMatcher = pathToRegexp(redirect.source);

describe("the API host's redirect", () => {
  it.each([
    "/",
    "/chat",
    "/models",
    "/robots.txt",
    "/api/health",
    "/v10",
    "/api/publicity",
  ])("sends %s to the main site", (path) => {
    expect(redirectMatcher.test(path)).toBe(true);
  });

  it.each([
    "/v1",
    "/v1/models",
    "/v1/chat/completions",
    "/cursor/v1/chat/completions",
    "/api/public/v1/models",
  ])("leaves %s alone, because the API serves it", (path) => {
    expect(redirectMatcher.test(path)).toBe(false);
  });

  it("applies only on the API host, temporarily, to the main site", () => {
    expect(redirect.has).toEqual([{ type: "host", value: PUBLIC_API_HOST }]);
    expect(redirect.permanent).toBe(false);
    expect(redirect.destination).toBe(MAIN_SITE_URL);
  });
});

describe("the API host's rewrites", () => {
  const rewrites = publicApiHostRewrites();

  it("maps /v1/* and /cursor/v1/* onto the public routes", () => {
    expect(
      rewrites.map(({ source, destination }) => [source, destination])
    ).toEqual([
      ["/v1/:path*", "/api/public/v1/:path*"],
      ["/cursor/v1/:path*", "/api/public/cursor/v1/:path*"],
    ]);
  });

  it("applies only on the API host", () => {
    for (const rewrite of rewrites) {
      expect(rewrite.has).toEqual([{ type: "host", value: PUBLIC_API_HOST }]);
    }
  });

  it("matches what a client sends", () => {
    const [v1Rewrite, cursorRewrite] = rewrites.map(({ source }) =>
      pathToRegexp(source)
    );

    expect(v1Rewrite.test("/v1/models")).toBe(true);
    expect(cursorRewrite.test("/cursor/v1/chat/completions")).toBe(true);
    expect(v1Rewrite.test("/cursor/v1/chat/completions")).toBe(false);
  });
});
