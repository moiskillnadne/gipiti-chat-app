import { describe, expect, it } from "vitest";

import { isSamePageUrl } from "@/server/integrations/web-search/same-page-url";

describe("isSamePageUrl", () => {
  it.each([
    ["http://a.example/x", "https://a.example/x"],
    ["https://www.a.example/x", "https://a.example/x"],
    ["https://A.example/x/", "https://a.example/x"],
    ["https://a.example", "https://a.example/"],
    ["https://a.example/x#part", "https://a.example/x"],
    [
      "https://ru.wikipedia.org/wiki/Тула",
      "https://ru.wikipedia.org/wiki/%D0%A2%D1%83%D0%BB%D0%B0",
    ],
    [
      "https://ru.wikipedia.org/wiki/%d0%a2%d1%83%d0%bb%d0%b0",
      "https://ru.wikipedia.org/wiki/Тула",
    ],
    ["https://объясняем.рф/", "https://xn--90aivcdt6dxbc.xn--p1ai"],
    ["https://a.example/?q=%D0%B0", "https://a.example/?q=а"],
    ["https://a.example/x?ysclid=1", "https://a.example/x"],
    ["https://a.example/x", "https://a.example/x?utm_source=test"],
    ["https://a.example/x?id=1&gclid=2", "https://a.example/x?id=1"],
    ["https://a.example/a%2fb", "https://a.example/a%2Fb"],
    ["https://a.example/#/page", "https://a.example/#/page"],
    ["https://a.example/#!/%d0%b0", "https://a.example/#!/а"],
  ])("takes %s and %s as one page", (requested, found) => {
    expect(isSamePageUrl(requested, found)).toBe(true);
  });

  it.each([
    ["https://a.example/x", "https://a.example/y"],
    ["https://a.example/x?id=1", "https://a.example/x?id=2"],
    ["https://a.example/x?id=1", "https://a.example/x"],
    ["https://a.example/X", "https://a.example/x"],
    ["https://a.example/a%2Fb", "https://a.example/a/b"],
    ["https://sub.a.example/x", "https://a.example/x"],
    ["https://a.example:8443/x", "https://a.example/x"],
    ["ftp://a.example/x", "https://a.example/x"],
    ["not a url", "not a url"],
    ["https://a.example/x?id=1&utm_source=a", "https://a.example/x?id=2"],
    ["https://a.example/#/one", "https://a.example/#/two"],
    ["https://a.example/#!/one", "https://a.example/"],
    ["https://a.example/", "https://a.example/#/one"],
  ])("tells %s from %s", (requested, found) => {
    expect(isSamePageUrl(requested, found)).toBe(false);
  });
});
