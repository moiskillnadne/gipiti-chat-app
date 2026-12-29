import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as callback } from "@/app/api/sign-in/[provider]/callback/route";
import { GET as start } from "@/app/api/sign-in/[provider]/start/route";

const mocks = vi.hoisted(() => ({
  startSignIn: vi.fn(),
  finishCallback: vi.fn(),
  openExternalSession: vi.fn(),
  readSessionClaims: vi.fn(),
  isSessionVersionCurrent: vi.fn(),
}));
vi.mock("@/server/modules/auth/external/link-session", () => ({
  readSessionClaims: mocks.readSessionClaims,
}));
vi.mock("@/server/modules/auth/token-version", () => ({
  isSessionVersionCurrent: mocks.isSessionVersionCurrent,
}));

vi.mock("@/server/modules/auth/external/start-sign-in", () => ({
  startSignIn: mocks.startSignIn,
}));
vi.mock("@/server/modules/auth/external/finish-callback", () => ({
  finishCallback: mocks.finishCallback,
}));
vi.mock("@/server/modules/auth/external/open-session", () => ({
  openExternalSession: mocks.openExternalSession,
}));
vi.mock("@/server/modules/integrations/integration-config", () => ({
  getAppOrigin: () => "https://gipiti.ru",
}));

const context = { params: Promise.resolve({ provider: "yandex" }) };

const get = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(`https://gipiti.ru${path}`, { headers });

/** What every answer of the two routes must look like. */
const traceOf = (response: Response) => ({
  status: response.status,
  cacheControl: response.headers.get("cache-control"),
  referrerPolicy: response.headers.get("referrer-policy"),
});

const NO_TRACE = {
  status: 303,
  cacheControl: "no-store",
  referrerPolicy: "no-referrer",
};

const HTTP_ONLY_BROWSER_COOKIE = /__Host-gipiti_signin=secret;.*HttpOnly/i;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.startSignIn.mockResolvedValue({
    status: "started",
    authorizationUrl: "https://oauth.yandex.ru/authorize?state=x",
    browserSecret: "secret",
  });
  mocks.openExternalSession.mockResolvedValue(true);
});

describe("start", () => {
  it("creates nothing for a request from another site", async () => {
    const response = await start(
      get("/api/sign-in/yandex/start", { "sec-fetch-site": "cross-site" }),
      context
    );

    expect(traceOf(response)).toEqual(NO_TRACE);
    expect(response.headers.get("location")).toBe("https://gipiti.ru/login");
    expect(mocks.startSignIn).not.toHaveBeenCalled();
  });

  it.each([
    ["a fetch from a page", { "sec-fetch-mode": "cors" }],
    ["a subresource", { "sec-fetch-mode": "no-cors" }],
    ["a prefetch", { "sec-fetch-mode": "navigate", "sec-purpose": "prefetch" }],
    ["a prerender", { "sec-purpose": "prefetch;prerender" }],
  ])("creates nothing for %s", async (_case, headers) => {
    const response = await start(
      get("/api/sign-in/yandex/start", headers),
      context
    );

    expect(traceOf(response)).toEqual(NO_TRACE);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(mocks.startSignIn).not.toHaveBeenCalled();
  });

  it("starts for a navigation", async () => {
    await start(
      get("/api/sign-in/yandex/start", { "sec-fetch-mode": "navigate" }),
      context
    );

    expect(mocks.startSignIn).toHaveBeenCalledOnce();
  });

  it("sets the browser cookie and a device cookie", async () => {
    const response = await start(get("/api/sign-in/yandex/start"), context);

    expect(traceOf(response)).toEqual(NO_TRACE);
    const cookies = response.headers.getSetCookie().join("\n");
    expect(cookies).toContain("__Host-gipiti_signin=secret");
    expect(cookies).toMatch(HTTP_ONLY_BROWSER_COOKIE);
    expect(cookies).toContain("gipiti_did=");
  });

  it("links for a live session, with no device cookie", async () => {
    const claims = { userId: "user-1", tokenVersion: 0 };
    mocks.readSessionClaims.mockResolvedValue(claims);
    mocks.isSessionVersionCurrent.mockResolvedValue(true);

    const response = await start(
      get("/api/sign-in/yandex/start?purpose=link"),
      context
    );

    expect(mocks.startSignIn).toHaveBeenCalledWith(
      expect.objectContaining({ linkTo: claims })
    );
    expect(response.headers.getSetCookie().join()).not.toContain("gipiti_did");
  });

  it.each([
    ["no session", null],
    ["a session that stopped counting", { userId: "user-1", tokenVersion: 0 }],
  ])("starts no link with %s", async (_case, claims) => {
    mocks.readSessionClaims.mockResolvedValue(claims);
    mocks.isSessionVersionCurrent.mockResolvedValue(false);

    const response = await start(
      get("/api/sign-in/yandex/start?purpose=link"),
      context
    );

    expect(response.headers.get("location")).toBe(
      "https://gipiti.ru/login?callbackUrl=%2Faccount%2Fsecurity"
    );
    expect(mocks.startSignIn).not.toHaveBeenCalled();
  });

  it("answers our own code when the service is not offered", async () => {
    mocks.startSignIn.mockResolvedValue({ status: "unavailable" });

    const response = await start(get("/api/sign-in/yandex/start"), context);

    expect(response.headers.get("location")).toBe(
      "https://gipiti.ru/login?signin=unavailable&via=yandex"
    );
  });
});

describe("callback", () => {
  it("opens the session and goes where the visitor wanted", async () => {
    mocks.finishCallback.mockResolvedValue({
      status: "signed_in",
      ticket: "ticket",
      isNewAccount: true,
      returnTo: "/projects",
      browserSecret: null,
    });

    const response = await callback(
      get("/api/sign-in/yandex/callback?state=s&code=c"),
      context
    );

    expect(traceOf(response)).toEqual(NO_TRACE);
    expect(response.headers.get("location")).toBe("https://gipiti.ru/projects");
    const cookies = response.headers.getSetCookie().join("\n");
    expect(cookies).toContain("gipiti_signin_result=success.yandex.new");
    expect(cookies).not.toContain("ticket");
  });

  it("never follows a return address to another site", async () => {
    mocks.finishCallback.mockResolvedValue({
      status: "signed_in",
      ticket: "ticket",
      isNewAccount: false,
      returnTo: "//evil.test/x",
      browserSecret: null,
    });

    const response = await callback(
      get("/api/sign-in/yandex/callback"),
      context
    );

    expect(response.headers.get("location")).toBe("https://gipiti.ru/chat");
  });

  it("passes on only our own code on a refusal", async () => {
    mocks.finishCallback.mockResolvedValue({
      status: "failed",
      code: "cancelled",
      returnTo: null,
      browserSecret: null,
    });

    const response = await callback(
      get(
        "/api/sign-in/yandex/callback?error=access_denied&error_description=x"
      ),
      context
    );

    expect(response.headers.get("location")).toBe(
      "https://gipiti.ru/login?signin=cancelled&via=yandex"
    );
  });
});

describe("callback of a refusal", () => {
  it.each([
    ["/projects?a=1", "&callbackUrl=%2Fprojects%3Fa%3D1"],
    ["//evil.test/x", ""],
    ["/chat", ""],
    [null, ""],
  ])("carries the return address %s", async (returnTo, carried) => {
    mocks.finishCallback.mockResolvedValue({
      status: "failed",
      code: "cancelled",
      returnTo,
      browserSecret: null,
    });

    const response = await callback(
      get("/api/sign-in/yandex/callback"),
      context
    );

    expect(response.headers.get("location")).toBe(
      `https://gipiti.ru/login?signin=cancelled&via=yandex${carried}`
    );
  });
});

describe("callback of a link", () => {
  it("keeps the browser cookie on a stray return of a signed-in person", async () => {
    mocks.finishCallback.mockResolvedValue({
      status: "link_failed",
      code: "expired",
      returnTo: null,
      browserSecret: null,
    });

    const response = await callback(
      get("/api/sign-in/yandex/callback"),
      context
    );

    expect(response.headers.get("location")).toBe(
      "https://gipiti.ru/account/security?failed=expired&via=yandex"
    );
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it.each([
    [{ status: "linked" }, "linked=yandex"],
    [{ status: "link_failed", code: "taken" }, "failed=taken&via=yandex"],
  ])("goes back to the account with %o", async (result, query) => {
    mocks.finishCallback.mockResolvedValue({
      ...result,
      returnTo: null,
      browserSecret: null,
    });

    const response = await callback(
      get("/api/sign-in/yandex/callback"),
      context
    );

    expect(response.headers.get("location")).toBe(
      `https://gipiti.ru/account/security?${query}`
    );
    expect(mocks.openExternalSession).not.toHaveBeenCalled();
  });
});
