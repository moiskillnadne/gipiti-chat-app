import { describe, expect, it } from "vitest";

import { stripTrackingParams } from "@/server/integrations/web-search/strip-tracking-params";

describe("stripTrackingParams", () => {
  it.each([
    ["https://a.example/x?ysclid=1", "https://a.example/x"],
    ["https://a.example/x?utm_source=a&utm_new=b", "https://a.example/x"],
    [
      "https://a.example/x?yclid=1&gclid=2&fbclid=3&_openstat=4&srsltid=5",
      "https://a.example/x",
    ],
    [
      "https://a.example/x?q=a+b%20c&utm_medium=m&flag&e=#part",
      "https://a.example/x?q=a+b%20c&flag&e=#part",
    ],
  ])("cuts %s to %s", (address, expected) => {
    expect(stripTrackingParams(address)).toBe(expected);
  });

  it.each([
    "https://a.example/x",
    "https://a.example/x?id=2&from=mail&ref=a",
    "https://a.example/x?q=%D0%B0+1&utm=1",
    "https://a.example/#/page?utm_source=test",
  ])("leaves %s as it is", (address) => {
    expect(stripTrackingParams(address)).toBe(address);
  });
});
