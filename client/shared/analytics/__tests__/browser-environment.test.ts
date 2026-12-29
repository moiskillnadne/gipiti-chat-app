import { describe, expect, it } from "vitest";
import {
  parseUtmCookie,
  readBrowserEnvironment,
} from "@/client/shared/analytics/browser-environment";

const encodeUtm = (value: Record<string, string>): string =>
  `utm_params=${encodeURIComponent(JSON.stringify(value))}`;

describe("parseUtmCookie", () => {
  it("reads source, medium and campaign among other cookies", () => {
    const cookie = `a=1; ${encodeUtm({
      utm_source: "yandex",
      utm_medium: "cpc",
      utm_campaign: "winter",
      utm_term: "ignored",
    })}; b=2`;

    expect(parseUtmCookie(cookie)).toEqual({
      source: "yandex",
      medium: "cpc",
      campaign: "winter",
    });
  });

  it("fills missing fields with null", () => {
    expect(parseUtmCookie(encodeUtm({ utm_source: "tg" }))).toEqual({
      source: "tg",
      medium: null,
      campaign: null,
    });
  });

  it("drops a value that looks like an email address", () => {
    expect(
      parseUtmCookie(
        encodeUtm({ utm_source: "a@b.ru", utm_campaign: "winter" })
      )
    ).toEqual({ source: null, medium: null, campaign: "winter" });
  });

  it.each([
    ["no cookie", ""],
    ["another cookie", "a=1"],
    ["invalid JSON", "utm_params=%7Bnot-json"],
    ["invalid escape", "utm_params=%E0%A4%A"],
    ["a JSON array", `utm_params=${encodeURIComponent("[1]")}`],
    ["a JSON string", `utm_params=${encodeURIComponent('"x"')}`],
    ["an empty object", `utm_params=${encodeURIComponent("{}")}`],
    [
      "non-string values",
      encodeUtm({}).replace("%7B%7D", "%7B%22utm_source%22%3A1%7D"),
    ],
  ])("returns null for %s", (_label, cookie) => {
    expect(parseUtmCookie(cookie)).toBeNull();
  });
});

describe("readBrowserEnvironment", () => {
  it("returns nulls on the server", () => {
    expect(readBrowserEnvironment()).toEqual({
      path: null,
      buildId: null,
      viewport: null,
      utm: null,
      sessionId: null,
      entryPath: null,
      referrerHost: null,
    });
  });
});
