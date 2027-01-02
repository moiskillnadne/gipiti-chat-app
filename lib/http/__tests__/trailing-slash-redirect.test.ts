/**
 * The redirect of a trailing slash as the site answers it, against the one Next
 * makes by itself: SEO depends on it staying the same everywhere but on the
 * address of the app's error reports.
 */
import type { NextConfig } from "next";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";

import siteConfig from "@/next.config";

const ORIGIN = "https://gipiti.ru";

type Answer = { status: number; location: string | null };

const answer = async (
  nextConfig: NextConfig,
  address: string,
  host = "gipiti.ru"
): Promise<Answer> => {
  const response = await unstable_getResponseFromNextConfig({
    url: new URL(address, `https://${host}`).href,
    nextConfig,
    headers: { host },
  });

  return {
    status: response.status,
    location: response.headers.get("location"),
  };
};

const SLASHED_ADDRESSES = [
  "/models/",
  "/models/?utm_source=x&a=%D0%B0",
  "/models/perplexity-sonar-pro/",
  "/blog/",
  "/blog/a-b/",
  "/chat/",
  "/chat/abc/",
  "/login/",
  "/legal/offer/",
  "/account/",
  "/subscription/",
  "/i/0123456789/",
  "/no/such/page/",
  "/sitemap.xml/",
  "/robots.txt/",
  "/favicon.ico/",
  "/images/x.png/",
  "/.well-known/assetlinks.json/",
  "/.well-known/",
  "/api/health/",
  "/api/v1/journal/",
  "/api/v1/config/?x=1",
  "/api/chat/",
  "/api/v1/app-errors/",
  "/api/v1/app-errors/api/1/",
  "/app/android/",
  "/site-v2/models/",
  "/openapi.json/",
  "/models/a%20b/",
  "/%D1%82%D0%B5%D1%81%D1%82/",
  "/a+b/(c)/:d/",
];

const UNSLASHED_ADDRESSES = [
  "/",
  "/?a=1",
  "/models",
  "/chat",
  "/api/v1/config",
];

describe("the redirect of a trailing slash", () => {
  it.each(SLASHED_ADDRESSES)("answers %s as Next does", async (address) => {
    const byNext = await answer({}, address);
    const bySite = await answer(siteConfig, address);

    expect(byNext.status).toBe(308);
    expect(bySite).toEqual(byNext);
  });

  it("takes the slash off and keeps the query", async () => {
    const { location } = await answer(siteConfig, "/models/?a=1");

    expect(location).toBe(`${ORIGIN}/models?a=1`);
  });

  it.each(UNSLASHED_ADDRESSES)("leaves %s alone", async (address) => {
    const { status } = await answer(siteConfig, address);

    expect(status).toBe(200);
  });

  it.each([
    ["api.gipiti.ru", "/v1/models/"],
    ["www.gipiti.ru", "/models/"],
  ])("comes before the rules of %s", async (host, address) => {
    const byNext = await answer({}, address, host);
    const bySite = await answer(siteConfig, address, host);

    expect(bySite).toEqual(byNext);
  });

  it("leaves the app's error reports where they are posted", async () => {
    const { status } = await answer(
      siteConfig,
      "/api/v1/app-errors/api/4500000000000001/envelope/"
    );

    expect(status).toBe(200);
  });
});
