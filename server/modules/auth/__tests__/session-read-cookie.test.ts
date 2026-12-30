import { encode } from "next-auth/jwt";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { withoutLateSessionCookie } from "@/server/modules/auth/session-read-cookie";

const AUTH_SECRET = "test-auth-secret";

vi.mock("@/server/modules/auth/secret", () => ({
  getAuthSecret: () => "test-auth-secret",
}));

// Outside local development the session cookie carries the secure prefix.
const SESSION_COOKIE = "__Secure-authjs.session-token";
const CALLBACK_COOKIE = "__Secure-authjs.callback-url=%2F; Path=/";
const RENEWED = `${SESSION_COOKIE}=renewed; Path=/; HttpOnly; Secure`;
const DELETED = `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure`;
const NOW = new Date("2026-12-30T12:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;

const readWithCookieIssuedAgo = async (ageMs: number): Promise<Request> => {
  vi.setSystemTime(NOW.getTime() - ageMs);
  const value = await encode({
    token: { id: "user-1", ver: 1 },
    secret: AUTH_SECRET,
    salt: SESSION_COOKIE,
  });
  vi.setSystemTime(NOW);

  return new Request("https://gipiti.test/api/auth/session", {
    headers: { cookie: `${SESSION_COOKIE}=${value}` },
  });
};

const answerSetting = (...cookies: string[]): Response => {
  const headers = new Headers({ "content-type": "application/json" });
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }

  return new Response('{"user":{"id":"user-1"}}', { status: 200, headers });
};

describe("withoutLateSessionCookie", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);

    return () => {
      vi.useRealTimers();
    };
  });

  it("does not write a live session again on the day it was issued", async () => {
    const request = await readWithCookieIssuedAgo(HOUR_MS);

    const response = await withoutLateSessionCookie(
      request,
      answerSetting(CALLBACK_COOKIE, RENEWED)
    );

    expect(response.headers.getSetCookie()).toEqual([CALLBACK_COOKIE]);
  });

  it.each([1, 25])(
    "does not delete the cookie of an ended session %i hours old",
    async (ageHours) => {
      const request = await readWithCookieIssuedAgo(ageHours * HOUR_MS);

      const response = await withoutLateSessionCookie(
        request,
        answerSetting(DELETED)
      );

      expect(response.headers.getSetCookie()).toEqual([]);
    }
  );

  it("renews a live session once its cookie is over a day old", async () => {
    const request = await readWithCookieIssuedAgo(25 * HOUR_MS);

    const response = await withoutLateSessionCookie(
      request,
      answerSetting(CALLBACK_COOKIE, RENEWED)
    );

    expect(response.headers.getSetCookie()).toEqual([CALLBACK_COOKIE, RENEWED]);
  });

  it("drops every part of a split session cookie", async () => {
    const request = await readWithCookieIssuedAgo(HOUR_MS);

    const response = await withoutLateSessionCookie(
      request,
      answerSetting(
        DELETED,
        `${SESSION_COOKIE}.0=part; Path=/`,
        `${SESSION_COOKIE}.1=part; Path=/`
      )
    );

    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("lets Auth.js clear a cookie that cannot be read", async () => {
    const request = new Request("https://gipiti.test/api/auth/session", {
      headers: { cookie: `${SESSION_COOKIE}=not-a-session` },
    });

    const response = await withoutLateSessionCookie(
      request,
      answerSetting(DELETED)
    );

    expect(response.headers.getSetCookie()).toEqual([DELETED]);
  });

  it("keeps the status, the headers and the body of the answer", async () => {
    const request = await readWithCookieIssuedAgo(HOUR_MS);

    const response = await withoutLateSessionCookie(
      request,
      answerSetting(RENEWED)
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(await response.json()).toEqual({ user: { id: "user-1" } });
  });
});
