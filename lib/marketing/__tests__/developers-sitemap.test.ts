import { describe, expect, it } from "vitest";

import { getDevelopersSitemapEntries } from "../developers-sitemap";

describe("getDevelopersSitemapEntries", () => {
  it("lists the hub and the docs when the section is on", () => {
    const entries = getDevelopersSitemapEntries("https://gipiti.ru", true);

    expect(entries.map((entry) => [entry.url, entry.priority])).toEqual([
      ["https://gipiti.ru/developers", 0.9],
      ["https://gipiti.ru/developers/docs", 0.8],
    ]);
  });

  it("lists nothing while the section is off", () => {
    expect(getDevelopersSitemapEntries("https://gipiti.ru", false)).toEqual([]);
  });
});
