import { describe, expect, it } from "vitest";
import { assignSites } from "../assign-sites";
import { build, pageRead, search, tool } from "./fixtures";

describe("assignSites", () => {
  it("gives a repeated domain to the first query and counts it later", () => {
    const steps = build([
      search("курс", ["a.ru", "www.b.ru", "a.ru"]),
      search("ставка", ["b.ru", "a.ru", "c.ru"]),
      pageRead("https://c.ru/x"),
      pageRead("https://d.ru/x"),
    ]);

    const { sites, byStep } = assignSites(steps);

    expect(sites.map((site) => site.domain)).toEqual([
      "a.ru",
      "www.b.ru",
      "c.ru",
      "d.ru",
    ]);
    expect(byStep.get(steps[1].key)).toMatchObject({
      visibleSites: [{ domain: "c.ru" }],
      repeatedCount: 2,
    });
    expect(byStep.get(steps[2].key)?.visibleSites).toEqual([]);
  });

  it("shows all of eight sites", () => {
    const steps = build([
      search("курс", ["a.ru", "b.ru", "c.ru", "d.ru", "e.ru"]),
      search("ставка", ["f.ru", "g.ru", "h.ru"]),
    ]);

    const { byStep } = assignSites(steps);

    expect(byStep.get(steps[0].key)?.visibleSites).toHaveLength(5);
    expect(byStep.get(steps[0].key)?.hiddenSites).toEqual([]);
  });

  it("shows three sites per query above eight", () => {
    const steps = build([
      search("курс", ["a.ru", "b.ru", "c.ru", "d.ru", "e.ru"]),
      search("ставка", ["f.ru", "g.ru", "h.ru", "i.ru"]),
    ]);

    const { sites, byStep } = assignSites(steps);

    expect(sites).toHaveLength(9);
    expect(byStep.get(steps[0].key)?.visibleSites).toHaveLength(3);
    expect(byStep.get(steps[0].key)?.hiddenSites).toHaveLength(2);
    expect(byStep.get(steps[1].key)?.hiddenSites).toHaveLength(1);
  });

  it("links only http addresses", () => {
    const steps = build([
      tool(
        "webSearch",
        { query: "x" },
        {
          results: [
            { url: "javascript:alert(1)" },
            { url: "ftp://a.ru" },
            { url: "not an address" },
            { url: "https://ok.ru/" },
            {},
          ],
        }
      ),
    ]);

    const { sites } = assignSites(steps);

    expect(sites).toEqual([
      {
        url: "https://ok.ru/",
        domain: "ok.ru",
        displayDomain: "ok.ru",
        faviconUrl: "https://www.google.com/s2/favicons?domain=ok.ru&sz=64",
      },
    ]);
  });
});
