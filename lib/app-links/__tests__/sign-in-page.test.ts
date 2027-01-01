import { createHash } from "node:crypto";

import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { GET } from "@/app/app/sign-in/route";

const CODE = `${"aB3-_".repeat(8)}xyz`;

const STYLE_PATTERN = /<style>([\s\S]*)<\/style>/;
const HREF_PATTERN = /href="([^"]*)"/g;

const open = async (
  query: string
): Promise<{ response: Response; html: string; links: string[] }> => {
  const response = GET(
    new NextRequest(`https://gipiti.ru/app/sign-in${query}`)
  );
  const html = await response.text();
  const links = [...html.matchAll(HREF_PATTERN)].map((match) => match[1]);

  return { response, html, links };
};

const intent = (query: string): string =>
  `intent://gipiti.ru/app/sign-in?${query}#Intent;scheme=https;package=ru.gipiti.app;end`;

describe("GET /app/sign-in", () => {
  it("offers the app its code", async () => {
    const { html, links } = await open(`?code=${CODE}`);

    expect(links).toEqual([intent(`code=${CODE}`)]);
    expect(html).toContain("Вернитесь в приложение");
    expect(html).toContain("Открыть GIPITI");
  });

  it.each(["cancelled", "unavailable", "expired", "rate_limited"])(
    "offers the app the error %s",
    async (error) => {
      expect((await open(`?error=${error}`)).links).toEqual([
        intent(`error=${error}`),
      ]);
    }
  );

  it("copies nothing else of the query", async () => {
    const { html, links } = await open(`?code=${CODE}&next=%3Cscript%3E`);

    expect(links).toEqual([intent(`code=${CODE}`)]);
    expect(html).not.toContain("next");
    expect(html).not.toContain("<script");
  });

  it.each([
    "",
    "?code=",
    "?code=short",
    `?code=${CODE}a`,
    `?code=${CODE}%23Intent;package=evil.app;end`,
    `?code=${CODE}%3B`,
    "?code=%23Intent%3Bscheme%3Dhttps%3B",
    `?code=${CODE.slice(1)};`,
    `?code=${CODE.slice(1)}%22`,
    `?code=${CODE.slice(1)}%27`,
    "?code=%22%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E",
    `?code=${CODE.slice(1)}%253C`,
    `?code=${CODE.slice(1)}%0A`,
    "?error=other",
    "?error=cancelled%23Intent",
    "?error=%3Cscript%3E",
    `?code=${CODE}&error=cancelled`,
    "?code=&error=cancelled",
    `?code=${CODE}&code=${CODE}`,
    "?error=cancelled&error=expired",
    `?code[]=${CODE}`,
  ])("offers nothing for %j", async (query) => {
    const { html, links } = await open(query);

    expect(links).toEqual([]);
    expect(html).toContain("Начните вход в самом приложении.");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("Intent");
  });

  it("keeps the address to itself", async () => {
    const { response, html } = await open(`?code=${CODE}`);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.getSetCookie()).toEqual([]);
    const style = html.match(STYLE_PATTERN)?.[1] ?? "";
    const hash = createHash("sha256").update(style).digest("base64");
    expect(response.headers.get("content-security-policy")).toBe(
      `default-src 'none'; style-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
    );
  });
});
