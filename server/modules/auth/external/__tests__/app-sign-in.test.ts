import { describe, expect, it } from "vitest";

import {
  parseAppSignIn,
  readAppAttempt,
  toAppSignInError,
} from "@/server/modules/auth/external/app-sign-in";

const CHALLENGE = "a".repeat(43);

const query = (change: Record<string, string> = {}): URLSearchParams =>
  new URLSearchParams({
    app_redirect: "gipiti://sign-in",
    app_challenge: CHALLENGE,
    platform: "android",
    ...change,
  });

describe("parseAppSignIn", () => {
  it("reads a whole request", () => {
    expect(parseAppSignIn(query())).toEqual({
      redirect: "gipiti://sign-in",
      challenge: CHALLENGE,
      platform: "android",
    });
  });

  it.each<Record<string, string>>([
    { app_redirect: "gipiti://sign-in/" },
    { app_redirect: "GIPITI://sign-in" },
    { app_redirect: "gipiti://sign-in.evil" },
    { app_challenge: "a".repeat(42) },
    { app_challenge: "a".repeat(44) },
    { app_challenge: `${"a".repeat(42)}=` },
    { platform: "web" },
    { app_redirect: "https://gipiti.ru/app/sign-in/" },
    { app_redirect: "https://gipiti.ru/app/sign-in?a=1" },
    { app_redirect: "https://gipiti.ru.evil.test/app/sign-in" },
    { app_redirect: "http://gipiti.ru/app/sign-in" },
    { app_redirect: "https://www.gipiti.ru/app/sign-in" },
    { app_redirect: "https://gipiti.ru/app/sign-in", platform: "ios" },
  ])("refuses %o", (change) => {
    expect(parseAppSignIn(query(change))).toBeNull();
  });

  it("takes the verified link for Android", () => {
    const appRedirect = "https://gipiti.ru/app/sign-in";

    expect(parseAppSignIn(query({ app_redirect: appRedirect }))?.redirect).toBe(
      appRedirect
    );
  });

  it("keeps the scheme for both platforms", () => {
    expect(parseAppSignIn(query({ platform: "ios" }))?.platform).toBe("ios");
    expect(parseAppSignIn(query())?.platform).toBe("android");
  });
});

describe("readAppAttempt", () => {
  const stored = {
    appRedirect: "gipiti://sign-in",
    appChallenge: CHALLENGE,
    returnTo: "app:ios",
  };

  it("reads what the start stored", () => {
    expect(readAppAttempt(stored)?.platform).toBe("ios");
  });

  it.each([
    { appRedirect: null },
    { appRedirect: "https://evil.test/" },
    { appChallenge: null },
    { returnTo: "/chat" },
    { returnTo: "app:web" },
    { appRedirect: "https://gipiti.ru/app/sign-in", returnTo: "app:ios" },
  ])("refuses %o", (change) => {
    expect(readAppAttempt({ ...stored, ...change })).toBeNull();
  });
});

describe("readAppAttempt of the verified link", () => {
  it("reads it for Android", () => {
    const appRedirect = "https://gipiti.ru/app/sign-in";

    expect(
      readAppAttempt({
        appRedirect,
        appChallenge: CHALLENGE,
        returnTo: "app:android",
      })?.redirect
    ).toBe(appRedirect);
  });
});

describe("toAppSignInError", () => {
  it("names only the reasons the app knows", () => {
    expect(toAppSignInError("signup_closed")).toBe("unavailable");
    expect(toAppSignInError("disposable_email")).toBe("unavailable");
    expect(toAppSignInError("cancelled")).toBe("cancelled");
  });
});
