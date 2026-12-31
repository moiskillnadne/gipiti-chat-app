import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TASK_LANDING_PATHS } from "@/lib/marketing/task-landing-links";
import { proxy } from "@/proxy";
import { isNewLandingEnabled, isSignupEnabled } from "@/server/flags";
import { isSessionVersionCurrent } from "@/server/modules/auth/token-version";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));
vi.mock("@/server/flags", () => ({
  isSignupEnabled: vi.fn().mockResolvedValue(true),
  isNewLandingEnabled: { run: vi.fn() },
}));
vi.mock("@/server/modules/auth/secret", () => ({
  getAuthSecret: () => "test-auth-secret",
}));
// Every page of the test counts as ready: the list grows as sections land.
vi.mock("@/lib/experiments/ready-site-pages", () => ({
  READY_SITE_PAGES: [
    "/",
    "/models",
    "/models/[slug]",
    "/blog",
    "/blog/[slug]",
    "/developers",
    "/developers/docs",
    "/legal/offer",
    "/legal/privacy",
    "/legal/requisites",
    "/legal/support",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
  ],
}));
vi.mock("@/server/modules/auth/token-version", () => ({
  isSessionVersionCurrent: vi.fn(),
}));

const NEW_ID_COOKIE_PATTERN =
  /^gipiti_aid=[0-9a-f-]{36};.*Max-Age=34560000.*Secure.*HttpOnly.*SameSite=lax/i;
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1";
const COOKIE_VALUE_PATTERN = /^[^=]+=([^;]+)/;
const HTTP_ONLY_PREVIEW_PATTERN =
  /^gipiti_landing=new;.*Max-Age=86400.*Secure.*HttpOnly.*SameSite=lax/i;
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

// A failed flag read is not retried for 10 s: every test starts long after.
let now = Date.now();

beforeEach(() => {
  now += 60_000;
  vi.spyOn(Date, "now").mockReturnValue(now);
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

// The cookie stays: the request may be older than the browser's current cookie,
// and a deletion that arrives late would remove that one.
describe("proxy with a session whose token version is no longer current", () => {
  beforeEach(() => {
    vi.mocked(isSessionVersionCurrent).mockResolvedValue(false);
  });

  it("sends the visitor from a protected page to the login and leaves the cookie", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/chat"));

    // Assert
    expect(isSessionVersionCurrent).toHaveBeenCalledWith(sessionToken);
    expect(redirectTargetOf(response)).toBe("/login");
    expect(deletedCookiesOf(response)).toEqual([]);
  });

  it("shows the login page instead of bouncing back to the chat, which is what looped", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/login"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
    expect(deletedCookiesOf(response)).toEqual([]);
  });

  it("shows the landing page as to an anonymous visitor", async () => {
    // Act
    const response = await proxy(signedInRequestTo("/"));

    // Assert
    expect(redirectTargetOf(response)).toBeNull();
    expect(deletedCookiesOf(response)).toEqual([]);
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

describe("proxy and the home page test", () => {
  const ANONYMOUS_ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

  type LandingRequestOptions = {
    cookie?: string;
    userAgent?: string;
    accept?: string;
    method?: string;
  };

  const visit = (
    path: string,
    {
      cookie,
      userAgent = BROWSER_USER_AGENT,
      accept = "text/html,*/*",
      method = "GET",
    }: LandingRequestOptions = {}
  ): NextRequest =>
    new NextRequest(`${ORIGIN}${path}`, {
      method,
      headers: {
        accept,
        "user-agent": userAgent,
        ...(cookie && { cookie }),
      },
    });

  const rewriteTargetOf = (response: Response): string | null => {
    const target = response.headers.get("x-middleware-rewrite");
    return target
      ? `${new URL(target).pathname}${new URL(target).search}`
      : null;
  };

  const locationOf = (response: Response): string | null => {
    const location = response.headers.get("location");
    return location
      ? `${new URL(location).pathname}${new URL(location).search}`
      : null;
  };

  const setCookiesOf = (response: Response, name: string): string =>
    response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`${name}=`)) ?? "";

  const flag = vi.mocked(isNewLandingEnabled.run);

  beforeEach(() => {
    vi.mocked(getToken).mockResolvedValue(null);
    flag.mockResolvedValue(true);
  });

  it("asks the flag on the first visit with the id it sets", async () => {
    // Act
    const response = await proxy(visit("/?utm_source=ya"));

    // Assert
    const issuedId = setCookiesOf(response, "gipiti_aid").match(
      COOKIE_VALUE_PATTERN
    )?.[1];
    expect(flag).toHaveBeenCalledWith({
      identify: { visitor: { id: issuedId } },
    });
    expect(rewriteTargetOf(response)).toBe("/site-v2?utm_source=ya");
  });

  it("asks with the browser's own id on a later visit", async () => {
    // Arrange
    flag.mockResolvedValue(false);

    // Act
    const response = await proxy(
      visit("/", { cookie: `gipiti_aid=${ANONYMOUS_ID}` })
    );

    // Assert
    expect(flag).toHaveBeenCalledWith({
      identify: { visitor: { id: ANONYMOUS_ID } },
    });
    expect(rewriteTargetOf(response)).toBeNull();
    expect(locationOf(response)).toBeNull();
  });

  it("gives the client router's fetch the same page as a load", async () => {
    // Act
    const response = await proxy(
      visit("/", { accept: "*/*", cookie: `gipiti_aid=${ANONYMOUS_ID}` })
    );

    // Assert
    expect(rewriteTargetOf(response)).toBe("/site-v2");
  });

  it.each<[string, LandingRequestOptions]>([
    [
      "a search robot",
      { userAgent: "Mozilla/5.0 (compatible; YandexBot/3.0)" },
    ],
    ["a fetch with no id", { accept: "*/*" }],
  ])("marks the old page %s gets without asking", async (_label, options) => {
    // Act
    const response = await proxy(visit("/", options));

    // Assert
    expect(flag).not.toHaveBeenCalled();
    expect(rewriteTargetOf(response)).toBeNull();
    expect(setCookiesOf(response, "gipiti_landing_fallback")).toContain(
      "gipiti_landing_fallback=not_asked;"
    );
  });

  it("serves the old page and marks it when the flag fails", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flag.mockRejectedValue(new Error("down"));

    // Act
    const response = await proxy(visit("/"));

    // Assert
    expect(response.status).toBe(200);
    expect(rewriteTargetOf(response)).toBeNull();
    const mark = setCookiesOf(response, "gipiti_landing_fallback");
    expect(mark).toContain("gipiti_landing_fallback=flag_failed;");
    expect(mark).toContain("Max-Age=300");
    expect(mark).not.toContain("HttpOnly");
  });

  it.each([true, false])(
    "takes the mark away once the flag answers %s",
    async (isNew) => {
      // Arrange
      flag.mockResolvedValue(isNew);

      // Act
      const response = await proxy(
        visit("/", { cookie: "gipiti_landing_fallback=1" })
      );

      // Assert
      expect(setCookiesOf(response, "gipiti_landing_fallback")).toContain(
        "Max-Age=0"
      );
    }
  );

  it("sends no mark cookie to a browser that has none", async () => {
    // Act
    const response = await proxy(visit("/"));

    // Assert
    expect(setCookiesOf(response, "gipiti_landing_fallback")).toBe("");
  });

  it("keeps the Markdown view for agents", async () => {
    // Act
    const response = await proxy(visit("/", { accept: "text/markdown" }));

    // Assert
    expect(rewriteTargetOf(response)).toBe("/api/agent-markdown");
    expect(flag).not.toHaveBeenCalled();
  });

  it("starts a preview and keeps the other query parameters", async () => {
    // Act
    const response = await proxy(visit("/?landing=new&utm_source=tg"));

    // Assert
    expect(locationOf(response)).toBe("/?utm_source=tg");
    expect(setCookiesOf(response, "gipiti_landing")).toMatch(
      HTTP_ONLY_PREVIEW_PATTERN
    );
    const readable = setCookiesOf(response, "gipiti_landing_forced");
    expect(readable).toContain("gipiti_landing_forced=1;");
    expect(readable).not.toContain("HttpOnly");
    expect(flag).not.toHaveBeenCalled();
  });

  it("ends a preview with `auto`", async () => {
    // Act
    const response = await proxy(
      visit("/?landing=auto", { cookie: "gipiti_landing=new" })
    );

    // Assert
    expect(locationOf(response)).toBe("/");
    expect(setCookiesOf(response, "gipiti_landing")).toContain("Max-Age=0");
    expect(setCookiesOf(response, "gipiti_landing_forced")).toContain(
      "Max-Age=0"
    );
  });

  it("shows the previewed page to a signed-in visitor", async () => {
    // Arrange
    vi.mocked(getToken).mockResolvedValue(sessionToken as SessionToken);

    // Act
    const response = await proxy(
      visit("/", { cookie: `${SESSION_COOKIE}=x; gipiti_landing=new` })
    );

    // Assert
    expect(rewriteTargetOf(response)).toBe("/site-v2");
    expect(locationOf(response)).toBeNull();
  });

  it("sends a signed-in visitor to the chat without asking", async () => {
    // Arrange
    vi.mocked(getToken).mockResolvedValue(sessionToken as SessionToken);

    // Act
    const response = await proxy(visit("/", { cookie: `${SESSION_COOKIE}=x` }));

    // Assert
    expect(locationOf(response)).toBe("/chat");
    expect(flag).not.toHaveBeenCalled();
  });

  it("sends a signed-in preview to the chat on a client-side navigation", async () => {
    // Arrange
    vi.mocked(getToken).mockResolvedValue(sessionToken as SessionToken);

    // Act
    const response = await proxy(
      visit("/", {
        accept: "*/*",
        cookie: `${SESSION_COOKIE}=x; gipiti_landing=new`,
      })
    );

    // Assert
    expect(locationOf(response)).toBe("/chat");
    expect(rewriteTargetOf(response)).toBeNull();
  });

  it("leaves a stale session cookie alone on the new page too", async () => {
    // Arrange
    vi.mocked(getToken).mockResolvedValue(sessionToken as SessionToken);
    vi.mocked(isSessionVersionCurrent).mockResolvedValue(false);

    // Act
    const response = await proxy(visit("/", { cookie: `${SESSION_COOKIE}=x` }));

    // Assert
    expect(rewriteTargetOf(response)).toBe("/site-v2");
    expect(deletedCookiesOf(response)).toEqual([]);
  });

  it.each([
    ["/site-v2", "/"],
    ["/site-v2?utm_source=tg", "/?utm_source=tg"],
    ["/site-v2?landing=new", "/?landing=new"],
    ["/site-v2/models/gpt-6", "/models/gpt-6"],
    ["/site-v2/login", "/login"],
  ])("redirects %s to %s", async (path, location) => {
    // Act
    const response = await proxy(visit(path));

    // Assert
    expect(response.status).toBe(307);
    expect(locationOf(response)).toBe(location);
  });

  it.each([
    "/models",
    "/models/gpt-6",
    "/blog",
    "/blog/some-post",
    "/developers/docs",
    "/legal/offer",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
  ])("switches %s to its new version", async (path) => {
    // Act
    const response = await proxy(visit(`${path}?utm_source=ya`));

    // Assert
    expect(rewriteTargetOf(response)).toBe(`/site-v2${path}?utm_source=ya`);
    expect(flag).toHaveBeenCalledOnce();
  });

  it.each(["/blog/preview", "/manage-subscription", "/i/abc", "/nothing-here"])(
    "never switches %s",
    async (path) => {
      // Act
      const response = await proxy(
        visit(path, { cookie: "gipiti_landing=new" })
      );

      // Assert
      expect(rewriteTargetOf(response)).toBeNull();
      expect(flag).not.toHaveBeenCalled();
    }
  );

  it.each(["/models", "/blog/some-post", "/legal/offer"])(
    "switches %s for a signed-in visitor without reading the session",
    async (path) => {
      // Act
      const response = await proxy(
        visit(path, { cookie: `${SESSION_COOKIE}=x` })
      );

      // Assert
      expect(rewriteTargetOf(response)).toBe(`/site-v2${path}`);
      expect(getToken).not.toHaveBeenCalled();
    }
  );

  it.each(["/login", "/register", "/reset-password"])(
    "gives a form posted to %s the same version as its page",
    async (path) => {
      // Act
      const response = await proxy(
        visit(path, {
          method: "POST",
          accept: "text/x-component",
          cookie: `gipiti_aid=${ANONYMOUS_ID}`,
        })
      );

      // Assert
      expect(flag).toHaveBeenCalledOnce();
      expect(rewriteTargetOf(response)).toBe(`/site-v2${path}`);
    }
  );

  it("lets a posted form through to the old page when the flag fails", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flag.mockRejectedValue(new Error("down"));

    // Act
    const response = await proxy(
      visit("/login", {
        method: "POST",
        accept: "text/x-component",
        cookie: `gipiti_aid=${ANONYMOUS_ID}`,
      })
    );

    // Assert
    expect(response.status).toBe(200);
    expect(rewriteTargetOf(response)).toBeNull();
    expect(locationOf(response)).toBeNull();
  });

  it("previews a page and returns to it, keeping the other parameters", async () => {
    // Act
    const response = await proxy(
      visit("/login?callbackUrl=%2Fchat&landing=new")
    );

    // Assert
    expect(locationOf(response)).toBe("/login?callbackUrl=%2Fchat");
    expect(setCookiesOf(response, "gipiti_landing")).toMatch(
      HTTP_ONLY_PREVIEW_PATTERN
    );
  });

  it("keeps the device cookie on a new sign-up page", async () => {
    // Act
    const response = await proxy(visit("/register"));

    // Assert
    expect(rewriteTargetOf(response)).toBe("/site-v2/register");
    expect(setCookiesOf(response, "gipiti_did")).not.toBe("");
  });

  it("keeps a preview link when the sign-up is closed", async () => {
    // Arrange
    vi.mocked(isSignupEnabled).mockResolvedValueOnce(false);

    // Act
    const response = await proxy(visit("/register?landing=new"));

    // Assert
    expect(locationOf(response)).toBe("/login?landing=new");
  });

  it("closes the sign-up whatever the version", async () => {
    // Arrange
    vi.mocked(isSignupEnabled).mockResolvedValueOnce(false);

    // Act
    const response = await proxy(visit("/register"));

    // Assert
    expect(locationOf(response)).toBe("/login");
    expect(rewriteTargetOf(response)).toBeNull();
  });

  it.each([
    [true, "new"],
    [false, "old"],
  ])(
    "remembers for a day what the flag answered (%s)",
    async (isNew, split) => {
      // Arrange
      flag.mockResolvedValue(isNew);

      // Act
      const response = await proxy(visit("/models"));

      // Assert
      const remembered = setCookiesOf(response, "gipiti_site_split");
      expect(remembered).toContain(`gipiti_site_split=${split};`);
      expect(remembered).toContain("Max-Age=86400");
      expect(remembered).toContain("HttpOnly");
    }
  );

  it.each([
    ["new", "/site-v2/models"],
    ["old", null],
  ])("repeats the remembered %s when the flag fails", async (split, target) => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    flag.mockRejectedValue(new Error("down"));

    // Act
    const response = await proxy(
      visit("/models", { cookie: `gipiti_site_split=${split}` })
    );

    // Assert
    expect(rewriteTargetOf(response)).toBe(target);
    expect(setCookiesOf(response, "gipiti_landing_fallback")).toBe("");
    expect(setCookiesOf(response, "gipiti_site_split")).toBe("");
  });

  it.each<[string, string, LandingRequestOptions]>([
    [
      "a crawler",
      "/models",
      { userAgent: "Mozilla/5.0 (compatible; YandexBot/3.0)" },
    ],
    ["a preview", "/models", { cookie: "gipiti_landing=new" }],
    ["a preview command", "/models?landing=new", {}],
  ])("remembers nothing from %s", async (_label, path, options) => {
    // Act
    const response = await proxy(visit(path, options));

    // Assert
    expect(setCookiesOf(response, "gipiti_site_split")).toBe("");
  });

  it.each([
    ["new", "/site-v2/login"],
    ["old", null],
  ])(
    "answers a form posted from the %s page with it, without asking",
    async (postedFrom, target) => {
      // Act
      const response = await proxy(
        visit("/login", {
          method: "POST",
          accept: "text/x-component",
          cookie: `gipiti_aid=${ANONYMOUS_ID}; gipiti_form_version=${postedFrom}`,
        })
      );

      // Assert
      expect(flag).not.toHaveBeenCalled();
      expect(rewriteTargetOf(response)).toBe(target);
    }
  );

  it.each(["/site-v2//evil.example/x", "/site-v2///evil.example/x"])(
    "keeps the redirect from %s on this site",
    async (path) => {
      // Act
      const response = await proxy(visit(path));

      // Assert
      const location = response.headers.get("location") ?? "";
      expect(new URL(location).origin).toBe(ORIGIN);
    }
  );
});

describe("proxy and the landings by task", () => {
  it.each(Object.values(TASK_LANDING_PATHS))(
    "serves %s as an ordinary public page, also to a signed-in visitor",
    async (path) => {
      // Act
      const response = await proxy(
        new NextRequest(`${ORIGIN}${path}`, {
          headers: {
            accept: "text/html",
            cookie: `${SESSION_COOKIE}=encrypted`,
            "user-agent": BROWSER_USER_AGENT,
          },
        })
      );

      // Assert
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(isNewLandingEnabled.run).not.toHaveBeenCalled();
      expect(getToken).not.toHaveBeenCalled();
    }
  );

  it("serves the Markdown view to an agent", async () => {
    // Act
    const response = await proxy(
      new NextRequest(`${ORIGIN}${TASK_LANDING_PATHS.video}`, {
        headers: { accept: "text/markdown" },
      })
    );

    // Assert
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      `${ORIGIN}/api/agent-markdown${TASK_LANDING_PATHS.video}`
    );
  });
});
