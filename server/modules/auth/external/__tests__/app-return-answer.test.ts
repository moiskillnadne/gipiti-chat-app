import { describe, expect, it } from "vitest";

import { ANDROID_SIGN_IN_URL } from "@/lib/app-links/android-app";
import { SIGN_IN_PAGE_CONTENT_SECURITY_POLICY } from "@/lib/app-links/sign-in-page-policy";
import type { AppReturn } from "@/server/modules/auth/external/app-return";
import { answerAppReturn } from "@/server/modules/auth/external/app-return-answer";
import {
  InvalidAppReturnError,
  toAppIntentUrl,
} from "@/server/modules/auth/external/app-return-page";

const CODE = "a".repeat(43);

const CHROME_BRANDS =
  '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"';

const hints = (brands: string, platform = '"Android"'): Headers =>
  new Headers({ "sec-ch-ua": brands, "sec-ch-ua-platform": platform });

const intent = (query: string): string =>
  `intent://gipiti.ru/app/sign-in?${query}#Intent;scheme=https;package=ru.gipiti.app;end`;

const answerAndroid = (serviceReturnHeaders: Headers, result: AppReturn) =>
  answerAppReturn({
    redirect: ANDROID_SIGN_IN_URL,
    result,
    serviceReturnHeaders,
  });

describe("answerAppReturn for Android", () => {
  it.each<[AppReturn, string]>([
    [{ code: CODE }, `code=${CODE}`],
    [{ error: "cancelled" }, "error=cancelled"],
  ])("redirects Google Chrome to the intent with %o", (result, query) => {
    const answer = answerAndroid(hints(CHROME_BRANDS), result);

    expect(answer).toEqual({
      status: 303,
      headers: {
        Location: intent(query),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
      body: null,
    });
    expect(answer.headers.Location).not.toContain("browser_fallback_url");
  });

  it.each<[string, Headers]>([
    ["no hints", new Headers()],
    ["no platform", new Headers({ "sec-ch-ua": CHROME_BRANDS })],
    ["no brands", new Headers({ "sec-ch-ua-platform": '"Android"' })],
    [
      "Yandex",
      hints('"Chromium";v="128", "YaBrowser";v="24", "Yowser";v="2.5"'),
    ],
    ["Samsung", hints('"Samsung Internet";v="27", "Chromium";v="125"')],
    ["Edge", hints('"Microsoft Edge";v="131", "Chromium";v="131"')],
    ["a WebView", hints('"Android WebView";v="131", "Chromium";v="131"')],
    ["desktop Chrome", hints(CHROME_BRANDS, '"Windows"')],
    ["an unquoted platform", hints(CHROME_BRANDS, "Android")],
    ["a longer brand", hints('"Google Chrome Lite";v="1"')],
    ["a brand inside a value", hints('"x";v="Google Chrome"')],
    ["a brand with no version", hints('"Google Chrome"')],
    ["a user agent only", new Headers({ "user-agent": "Android Chrome/131" })],
  ])("gives the page to %s", (_browser, requestHeaders) => {
    const answer = answerAndroid(requestHeaders, { code: CODE });

    expect(answer.status).toBe(200);
    expect(answer.headers).toEqual({
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow",
      "Content-Security-Policy": SIGN_IN_PAGE_CONTENT_SECURITY_POLICY,
    });
    expect(answer.body).toContain(`href="${intent(`code=${CODE}`)}"`);
    expect(answer.body).toContain("Вернитесь в приложение");
    expect(answer.body).not.toContain("https://");
  });
});

describe("answerAppReturn for Android away from the service's callback", () => {
  it("gives Google Chrome the page too", () => {
    const answer = answerAppReturn({
      redirect: ANDROID_SIGN_IN_URL,
      result: { code: CODE },
    });

    expect(answer.status).toBe(200);
    expect(answer.body).toContain(`href="${intent(`code=${CODE}`)}"`);
  });
});

describe("answerAppReturn for iOS", () => {
  it("keeps the scheme, whatever the browser says", () => {
    const answer = answerAppReturn({
      redirect: "gipiti://sign-in",
      result: { code: CODE },
      serviceReturnHeaders: hints(CHROME_BRANDS),
    });

    expect(answer.status).toBe(303);
    expect(answer.headers.Location).toBe(`gipiti://sign-in?code=${CODE}`);
  });
});

describe("toAppIntentUrl", () => {
  it.each([
    { code: "short" },
    { code: `${CODE.slice(1)};` },
    { code: `${CODE}#Intent;package=evil.app;end` },
    { error: "other" },
    { error: "cancelled#Intent" },
  ])("refuses %o", (result) => {
    expect(() => toAppIntentUrl(result as AppReturn)).toThrow(
      InvalidAppReturnError
    );
  });
});
