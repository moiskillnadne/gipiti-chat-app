import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { proxy } from "@/proxy";
import { isSessionVersionCurrent } from "@/server/modules/auth/token-version";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/server/modules/auth/secret", () => ({
  getAuthSecret: () => "test-auth-secret",
}));
vi.mock("@/server/modules/auth/token-version", () => ({
  isSessionVersionCurrent: vi.fn(),
}));

const NEW_ID_COOKIE_PATTERN =
  /^gipiti_aid=[0-9a-f-]{36};.*Max-Age=34560000.*Secure.*HttpOnly.*SameSite=lax/i;
const ORIGIN = "https://gipiti.test";
// Outside local development the session cookie carries the secure prefix.
const SESSION_COOKIE = "__Secure-authjs.session-token";
const sessionToken = { id: "user-1", ver: 1 };

type SessionToken = Awaited<ReturnType<typeof getToken>>;

const requestTo = (path: string, cookieHeader?: string): NextRequest =>
  new NextRequest(`${ORIGIN}${path}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
  });

const signedInRequestTo = (path: string): NextRequest =>
  requestTo(path, `${SESSION_COOKIE}=encrypted; utm_params=kept`);

const redirectTargetOf = (response: Response): string | null => {
  const location = response.headers.get("location");
  return location ? new URL(location).pathname : null;
};

const deletedCookiesOf = (response: Response): string[] =>
  response.headers
    .getSetCookie()
    .filter((cookie) => cookie.includes("Max-Age=0"))
    .map((cookie) => cookie.split("=")[0]);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getToken).mockResolvedValue(sessionToken as SessionToken);
  vi.mocked(isSessionVersionCurrent).mockResolvedValue(true);
});

describe("proxy with a live session", () => {
  it.each<[string, string]>([
    ["the landing page", "/"],
    ["the login page", "/login"],
  ])("sends a signed-in visitor from %s to the chat", async (_case, path) => {
    // Act
    const response = await proxy(signedInRequestTo(path));

    // Assert
    expect(redirectTargetOf(response)).toBe("/chat");
    expect(deletedCookiesOf(response)).toEqual([]);
  });

  it("lets a signed-in visitor into a protected page", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/chat"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
    expect(deletedCookiesOf(response)).toEqual([]);
  });
});

describe("proxy with a session whose token version is no longer current", () => {
  beforeEach(() => {
    vi.mocked(isSessionVersionCurrent).mockResolvedValue(false);
  });

  it("sends the visitor from a protected page to the login and deletes the cookie", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/chat"));

    // Assert
    expect(isSessionVersionCurrent).toHaveBeenCalledWith(sessionToken);
    expect(redirectTargetOf(response)).toBe("/login");
    expect(deletedCookiesOf(response)).toEqual([SESSION_COOKIE]);
  });

  it("shows the login page instead of bouncing back to the chat, which is what looped", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/login"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
    expect(deletedCookiesOf(response)).toEqual([SESSION_COOKIE]);
  });

  it("shows the landing page as to an anonymous visitor", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
    expect(deletedCookiesOf(response)).toEqual([SESSION_COOKIE]);
  });

  it("deletes every chunk of a split session cookie, as a secure cookie", async () => {
    // Arrange
    const request = requestTo(
      "/chat",
      `${SESSION_COOKIE}.0=part; ${SESSION_COOKIE}.1=part`
    );

    // Act
    const response = await proxy(request);

    // Assert
    expect(deletedCookiesOf(response)).toEqual([
      `${SESSION_COOKIE}.0`,
      `${SESSION_COOKIE}.1`,
    ]);
    for (const cookie of response.headers.getSetCookie()) {
      expect(cookie).toContain("Secure");
      expect(cookie).toContain("Path=/");
    }
  });
});

describe("proxy without a session", () => {
  beforeEach(() => {
    vi.mocked(getToken).mockResolvedValue(null);
  });

  it("sends an anonymous visitor from a protected page to the login", async () => {
    // Act
    const response = await proxy(requestTo("/chat"));

    // Assert
    expect(redirectTargetOf(response)).toBe("/login");
    expect(isSessionVersionCurrent).not.toHaveBeenCalled();
  });

  it("sends an anonymous visitor of the email confirmation to the login", async () => {
    // Act
    const response = await proxy(requestTo("/subscription/verify-email"));

    // Assert
    expect(redirectTargetOf(response)).toBe("/login");
  });

  it.each([
    "/account",
    "/account/subscription",
    "/account/spending",
    "/account/spending/operations",
    "/account/api-keys",
    "/account/api-keys/docs",
    "/account/security",
  ])("sends an anonymous visitor from %s to the login", async (pathname) => {
    // Act
    const response = await proxy(requestTo(pathname));

    // Assert
    expect(redirectTargetOf(response)).toBe("/login");
  });

  it("lets an unknown path under /account fall through to a 404", async () => {
    // Act
    const response = await proxy(requestTo("/account/nothing"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
  });

  it("does not read the session on a page where it decides nothing", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/legal/terms"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
    expect(isSessionVersionCurrent).not.toHaveBeenCalled();
  });
});

describe("proxy on an invite link", () => {
  beforeEach(() => {
    vi.mocked(getToken).mockResolvedValue(null);
  });

  const referralCookieOf = (response: Response): string | undefined =>
    response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith("gipiti_ref="));

  it("remembers the code for thirty days, out of reach of scripts", async () => {
    // Act
    const response = await proxy(requestTo("/i/0123456789"));

    // Assert
    const cookie = referralCookieOf(response);
    expect(cookie).toContain("gipiti_ref=0123456789");
    expect(cookie).toContain("Max-Age=2592000");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("HttpOnly");
    expect(cookie?.toLowerCase()).toContain("samesite=lax");
    expect(cookie).toContain("Secure");
    expect(redirectTargetOf(response)).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
  });

  it("lets the last link followed win", async () => {
    // Act
    const response = await proxy(
      requestTo("/i/abcdef0123", "gipiti_ref=0123456789")
    );

    // Assert
    expect(referralCookieOf(response)).toContain("gipiti_ref=abcdef0123");
  });

  it.each([
    "/i/short",
    "/i/ABCDEF0123",
    "/i/0123456789a",
    "/i/0123456789/more",
  ])("sets nothing for %s", async (path) => {
    // Act
    const response = await proxy(requestTo(path));

    // Assert
    expect(referralCookieOf(response)).toBeUndefined();
  });

  it("sets nothing for a request other than GET", async () => {
    // Arrange
    const request = new NextRequest(`${ORIGIN}/i/0123456789`, {
      method: "HEAD",
    });

    // Act
    const response = await proxy(request);

    // Assert
    expect(referralCookieOf(response)).toBeUndefined();
  });
});

describe("proxy and the anonymous analytics id", () => {
  const ANONYMOUS_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

  const navigate = (
    path: string,
    { cookie, accept = "text/html,*/*", method = "GET" } = {} as {
      cookie?: string;
      accept?: string;
      method?: string;
    }
  ): NextRequest =>
    new NextRequest(`${ORIGIN}${path}`, {
      method,
      headers: { accept, ...(cookie && { cookie }) },
    });

  const anonymousCookieOf = (response: Response): string | undefined =>
    response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith("gipiti_aid="));

  beforeEach(() => {
    vi.mocked(getToken).mockResolvedValue(null);
  });

  it.each(["/", "/models", "/register", "/i/0123456789"])(
    "gives a visitor of %s a readable-by-server-only id",
    async (path) => {
      const response = await proxy(navigate(path));

      expect(anonymousCookieOf(response)).toMatch(NEW_ID_COOKIE_PATTERN);
    }
  );

  it("sets it on a redirect too", async () => {
    const response = await proxy(navigate("/chat"));

    expect(redirectTargetOf(response)).toBe("/login");
    expect(anonymousCookieOf(response)).toBeDefined();
  });

  it("keeps a valid id and replaces a malformed one", async () => {
    const kept = await proxy(
      navigate("/", { cookie: `gipiti_aid=${ANONYMOUS_ID}` })
    );
    const replaced = await proxy(navigate("/", { cookie: "gipiti_aid=junk" }));

    expect(anonymousCookieOf(kept)).toBeUndefined();
    expect(anonymousCookieOf(replaced)).toBeDefined();
  });

  it.each([
    ["a Markdown request", "/", { accept: "text/markdown, text/html" }],
    ["a fetch", "/", { accept: "*/*" }],
    ["a POST", "/register", { method: "POST" }],
    ["machine metadata", "/.well-known/api-catalog", {}],
    ["the ping", "/ping", {}],
  ])("gives none to %s", async (_label, path, options) => {
    const response = await proxy(navigate(path, options));

    expect(anonymousCookieOf(response)).toBeUndefined();
  });
});
