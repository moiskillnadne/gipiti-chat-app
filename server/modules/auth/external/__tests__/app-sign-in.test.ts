import { describe, expect, it } from "vitest";

import {
  parseAppSignIn,
  readAppAttempt,
  toAppSignInError,
} from "@/server/modules/auth/external/app-sign-in";

const CHALLENGE = "a".repeat(43);

const LINK = "https://gipiti.ru/app/sign-in";
const SCHEME = "gipiti://sign-in";

/** Every pair of a platform and an address, and whether it is allowed. */
const PAIRS = [
  { platform: "android", redirect: LINK, isAllowed: true },
  { platform: "android", redirect: SCHEME, isAllowed: false },
  { platform: "ios", redirect: SCHEME, isAllowed: true },
  { platform: "ios", redirect: LINK, isAllowed: false },
];

const query = (change: Record<string, string> = {}): URLSearchParams =>
  new URLSearchParams({
    app_redirect: LINK,
    app_challenge: CHALLENGE,
    platform: "android",
    ...change,
  });

describe("parseAppSignIn", () => {
  it("reads a whole request", () => {
    expect(parseAppSignIn(query())).toEqual({
      redirect: LINK,
      challenge: CHALLENGE,
      platform: "android",
    });
  });

  it.each<Record<string, string>>([
    { app_redirect: "gipiti://sign-in/", platform: "ios" },
    { app_redirect: "GIPITI://sign-in", platform: "ios" },
    { app_redirect: "gipiti://sign-in.evil", platform: "ios" },
    { app_challenge: "a".repeat(42) },
    { app_challenge: "a".repeat(44) },
    { app_challenge: `${"a".repeat(42)}=` },
    { platform: "web" },
    { app_redirect: `${LINK}/` },
    { app_redirect: `${LINK}?a=1` },
    { app_redirect: "https://gipiti.ru.evil.test/app/sign-in" },
    { app_redirect: "http://gipiti.ru/app/sign-in" },
    { app_redirect: "https://www.gipiti.ru/app/sign-in" },
  ])("refuses %o", (change) => {
    expect(parseAppSignIn(query(change))).toBeNull();
  });

  it.each(PAIRS)(
    "$platform with $redirect is allowed: $isAllowed",
    ({ platform, redirect, isAllowed }) => {
      const parsed = parseAppSignIn(
        query({ platform, app_redirect: redirect })
      );

      expect(parsed?.redirect ?? null).toBe(isAllowed ? redirect : null);
    }
  );
});

describe("readAppAttempt", () => {
  const stored = {
    appRedirect: SCHEME,
    appChallenge: CHALLENGE,
    returnTo: "app:ios",
  };

  it.each(PAIRS)(
    "reads a stored $platform attempt with $redirect: $isAllowed",
    ({ platform, redirect, isAllowed }) => {
      const read = readAppAttempt({
        appRedirect: redirect,
        appChallenge: CHALLENGE,
        returnTo: `app:${platform}`,
      });

      expect(read?.platform ?? null).toBe(isAllowed ? platform : null);
    }
  );

  it.each([
    { appRedirect: null },
    { appRedirect: "https://evil.test/" },
    { appChallenge: null },
    { returnTo: "/chat" },
    { returnTo: "app:web" },
  ])("refuses %o", (change) => {
    expect(readAppAttempt({ ...stored, ...change })).toBeNull();
  });
});

describe("toAppSignInError", () => {
  it("names only the reasons the app knows", () => {
    expect(toAppSignInError("signup_closed")).toBe("unavailable");
    expect(toAppSignInError("disposable_email")).toBe("unavailable");
    expect(toAppSignInError("cancelled")).toBe("cancelled");
  });
});
