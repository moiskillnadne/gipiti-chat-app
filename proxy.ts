import { type NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { isMarkdownNegotiablePath } from "./lib/agent-discovery/markdown/paths";
import {
  ANONYMOUS_ID_COOKIE_MAX_AGE_SECONDS,
  ANONYMOUS_ID_COOKIE_NAME,
  parseAnonymousId,
} from "./lib/analytics/anonymous-id-cookie";
import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  parseDeviceId,
} from "./lib/auth/device-cookie";
import {
  parseReferralLinkPath,
  REFERRAL_COOKIE_MAX_AGE_SECONDS,
  REFERRAL_COOKIE_NAME,
} from "./lib/auth/referral-cookie";
import {
  LANDING_FALLBACK_COOKIE_NAME,
  LANDING_FALLBACK_MAX_AGE_SECONDS,
  LANDING_FORCED_COOKIE_NAME,
  LANDING_PATH,
  LANDING_PREVIEW_COOKIE_NAME,
  LANDING_PREVIEW_MAX_AGE_SECONDS,
  LANDING_QUERY_PARAMETER,
  LANDING_V2_PATH,
} from "./lib/experiments/landing-experiment";
import {
  type LandingDecision,
  type LandingRequest,
  needsLandingFlag,
  resolveLandingVariant,
} from "./lib/experiments/resolve-landing-variant";
import { isDevelopmentEnvironment } from "./server/env";
import { evaluateLandingFlag } from "./server/experiments/evaluate-landing-flag";
import { isCrawler } from "./server/experiments/is-crawler";
import { isSignupEnabled } from "./server/flags";
import { sessionCookieNamesAmong } from "./server/http/session-cookie";
import { getAuthSecret } from "./server/modules/auth/secret";
import { isSessionVersionCurrent } from "./server/modules/auth/token-version";

const AUTH_ROUTES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
];

/**
 * Routes that exist and require a session. Anything not listed here is either
 * public or does not exist, and in both cases must fall through to Next so an
 * unknown path renders `not-found.tsx` with a 404.
 *
 * Sending unknown paths to `/login?callbackUrl=…` instead turns every stray URL
 * a crawler stumbles on into its own indexable copy of the login page — Search
 * Console reported exactly that as "Duplicate without user-selected canonical".
 * Each protected page also enforces its own `auth()` guard, so this list is
 * defence in depth rather than the only gate.
 */
const PROTECTED_ROUTE_PATTERNS = [
  /^\/chat(?:\/[^/]+)?$/,
  /^\/projects(?:\/[^/]+)?$/,
  /^\/prompts$/,
  /^\/subscription\/verify-email$/,
  /^\/manage-subscription$/,
  /^\/account(?:\/(?:subscription|spending(?:\/operations)?|api-keys(?:\/docs)?|security|memory|integrations|invite))?$/,
];

const isProtectedRoute = (pathname: string): boolean =>
  PROTECTED_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));

/**
 * Content negotiation for agents: `Accept: text/markdown` on a public page is
 * served the Markdown view of that page. HTML stays the default for browsers,
 * which ask for `text/html` and never list `text/markdown`.
 */
const wantsMarkdown = (request: NextRequest): boolean =>
  // HEAD is included so it reports the same headers its GET would.
  (request.method === "GET" || request.method === "HEAD") &&
  (request.headers.get("accept")?.includes("text/markdown") ?? false);

/** Auth.js marks its cookies `Secure` everywhere but in local development. */
const isSessionCookieSecure = !isDevelopmentEnvironment;

/**
 * Deletes the session cookie on the way out. Used for a session whose token
 * version is no longer the account's: `auth()` in a page refuses it but
 * cannot delete a cookie, so without this the page would send the visitor to
 * `/login` and this file, still seeing a readable cookie, back to `/chat`.
 */
const withoutSessionCookies = (
  request: NextRequest,
  response: NextResponse
): NextResponse => {
  const requestCookieNames = request.cookies
    .getAll()
    .map((cookie) => cookie.name);

  for (const cookieName of sessionCookieNamesAmong(
    requestCookieNames,
    isSessionCookieSecure
  )) {
    // The same attributes Auth.js sets: a `__Secure-` cookie is only
    // accepted, and so only deleted, with `Secure`.
    response.cookies.set({
      name: cookieName,
      value: "",
      maxAge: 0,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: isSessionCookieSecure,
    });
  }

  return response;
};

/**
 * Gives a browser without a valid device cookie a new one. The sign-up
 * records it, so a repeat sign-up from the same browser gets no bonuses.
 * Sign-out does not clear it.
 */
const withDeviceCookie = (
  request: NextRequest,
  response: NextResponse
): NextResponse => {
  if (parseDeviceId(request.cookies.get(DEVICE_COOKIE_NAME)?.value) !== null) {
    return response;
  }

  response.cookies.set({
    name: DEVICE_COOKIE_NAME,
    value: crypto.randomUUID(),
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !isDevelopmentEnvironment,
  });

  return response;
};

/**
 * Remembers who invited a visitor who followed `/i/<code>`; the sign-up reads
 * it. The last link followed wins. Whether the code invites anybody is for the
 * page to say, so nothing is looked up here.
 */
const withReferralCookie = (
  request: NextRequest,
  response: NextResponse
): NextResponse => {
  const referralCode = parseReferralLinkPath(request.nextUrl.pathname);
  if (request.method !== "GET" || referralCode === null) {
    return response;
  }

  response.cookies.set({
    name: REFERRAL_COOKIE_NAME,
    value: referralCode,
    maxAge: REFERRAL_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !isDevelopmentEnvironment,
  });

  return response;
};

/**
 * A browser loading an HTML page. Client-side navigations and prefetches are
 * fetches without `text/html`; the Markdown view, the machine metadata and
 * Playwright's `/ping` are not pages.
 */
const isPageNavigation = (request: NextRequest): boolean => {
  const { pathname } = request.nextUrl;

  return (
    request.method === "GET" &&
    (request.headers.get("accept")?.includes("text/html") ?? false) &&
    !(wantsMarkdown(request) && isMarkdownNegotiablePath(pathname)) &&
    !pathname.startsWith("/.well-known/") &&
    !pathname.startsWith("/ping")
  );
};

/** The browser's anonymous id, and whether this answer has to set it. */
type Visitor = { id: string | null; isNew: boolean };

/**
 * A browser without a valid anonymous id gets a new one on a page load. It is
 * made before the request is routed, so that the home page's split sees the
 * same id on the first visit as on the next.
 */
const identifyVisitor = (request: NextRequest): Visitor => {
  const currentId = parseAnonymousId(
    request.cookies.get(ANONYMOUS_ID_COOKIE_NAME)?.value
  );
  if (currentId !== null || !isPageNavigation(request)) {
    return { id: currentId, isNew: false };
  }

  return { id: crypto.randomUUID(), isNew: true };
};

/**
 * Sets a new anonymous id, which first-party analytics counts visitors by.
 * JavaScript never reads it.
 */
const withAnonymousIdCookie = (
  { id, isNew }: Visitor,
  response: NextResponse
): NextResponse => {
  if (!(isNew && id)) {
    return response;
  }

  response.cookies.set({
    name: ANONYMOUS_ID_COOKIE_NAME,
    value: id,
    maxAge: ANONYMOUS_ID_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: !isDevelopmentEnvironment,
  });

  return response;
};

/** Sets or clears the preview cookie and its script-readable twin. */
const applyPreviewCookie = (
  command: LandingDecision["cookie"],
  response: NextResponse
): NextResponse => {
  if (!command) {
    return response;
  }
  const isCleared = command.action === "clear";
  const attributes = {
    maxAge: isCleared ? 0 : LANDING_PREVIEW_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax" as const,
    secure: !isDevelopmentEnvironment,
  };

  response.cookies.set({
    ...attributes,
    name: LANDING_PREVIEW_COOKIE_NAME,
    value: isCleared ? "" : command.value,
    httpOnly: true,
  });
  response.cookies.set({
    ...attributes,
    name: LANDING_FORCED_COOKIE_NAME,
    value: isCleared ? "" : "1",
    httpOnly: false,
  });

  return response;
};

/**
 * Marks an old page the split did not choose, so that its exposure is left out
 * of the test, and takes the mark away once the flag answers again.
 */
const applyFallbackMark = (
  request: NextRequest,
  mark: LandingDecision["fallbackMark"],
  response: NextResponse
): NextResponse => {
  const isCleared = mark === "clear";
  if (
    !mark ||
    (isCleared && !request.cookies.has(LANDING_FALLBACK_COOKIE_NAME))
  ) {
    return response;
  }

  response.cookies.set({
    name: LANDING_FALLBACK_COOKIE_NAME,
    value: isCleared ? "" : mark,
    maxAge: isCleared ? 0 : LANDING_FALLBACK_MAX_AGE_SECONDS,
    path: "/",
    httpOnly: false,
    sameSite: "lax",
    secure: !isDevelopmentEnvironment,
  });

  return response;
};

/** To `/` or `/chat`, keeping the query but for the preview parameter. */
const redirectFromLanding = (
  request: NextRequest,
  target: "/" | "/chat"
): NextResponse => {
  const url = new URL(target, request.url);
  if (target === LANDING_PATH) {
    url.search = request.nextUrl.search;
    // On `/` the parameter was the command; on the new page's own address it
    // still has to reach `/`.
    if (request.nextUrl.pathname === LANDING_PATH) {
      url.searchParams.delete(LANDING_QUERY_PARAMETER);
    }
  }

  return NextResponse.redirect(url);
};

/**
 * Answers `/` (and the new page's own address): which home page, or where to
 * go instead. Every GET is treated alike, so that the client router's fetches
 * and prefetches get the same variant as a full load; Next strips the headers
 * that would tell them apart anyway. Both pages stay static.
 */
const answerLanding = async (
  request: NextRequest,
  visitor: Visitor,
  hasSession: boolean
): Promise<NextResponse> => {
  const { pathname, searchParams } = request.nextUrl;
  const landingRequest: LandingRequest = {
    path: pathname,
    // A form or a HEAD probe is not a preview command.
    landingQuery:
      request.method === "GET"
        ? searchParams.get(LANDING_QUERY_PARAMETER)
        : null,
    previewCookie: request.cookies.get(LANDING_PREVIEW_COOKIE_NAME)?.value,
    hasSession,
    isPageLoad: isPageNavigation(request),
  };
  const isSplit =
    request.method === "GET" &&
    visitor.id !== null &&
    needsLandingFlag(landingRequest) &&
    !isCrawler(request.headers.get("user-agent"));
  const { variant, cookie, redirect, fallbackMark } = resolveLandingVariant({
    ...landingRequest,
    flagResult:
      isSplit && visitor.id ? await evaluateLandingFlag(visitor.id) : null,
  });

  if (redirect) {
    return applyPreviewCookie(cookie, redirectFromLanding(request, redirect));
  }

  const url = new URL(LANDING_V2_PATH, request.url);
  url.search = request.nextUrl.search;

  return applyFallbackMark(
    request,
    fallbackMark,
    variant === "new" ? NextResponse.rewrite(url) : NextResponse.next()
  );
};

const routeRequest = async (
  request: NextRequest,
  visitor: Visitor
): Promise<Response> => {
  const { pathname } = request.nextUrl;

  // Checked before the auth branches below: every Markdown-negotiable path is
  // public, and a rewrite keeps the agent on the page's own URL.
  if (wantsMarkdown(request) && isMarkdownNegotiablePath(pathname)) {
    // The page path rides along as URL segments: a rewritten route handler
    // still sees the original request's query string, so a parameter would be
    // lost, while the path it is routed on is not.
    // `/` maps to the bare route — appending it would leave a trailing slash
    // that Next redirects away, breaking the rewrite.
    const suffix = pathname === "/" ? "" : pathname;
    return NextResponse.rewrite(
      new URL(`/api/agent-markdown${suffix}`, request.url)
    );
  }

  if (pathname.startsWith("/i/")) {
    return withReferralCookie(request, NextResponse.next());
  }

  if (pathname.startsWith("/register")) {
    if (await isSignupEnabled()) {
      return withDeviceCookie(request, NextResponse.next());
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  // Machine metadata endpoints (Flags Explorer discovery, Vercel Toolbar
  // microfrontends config, etc.) expect JSON or 404 — never a login redirect.
  // The flags endpoint authenticates itself via FLAGS_SECRET.
  if (pathname.startsWith("/.well-known/")) {
    return NextResponse.next();
  }

  /*
   * Playwright starts the dev server and requires a 200 status to
   * begin the tests, so this ensures that the tests can start
   */
  if (pathname.startsWith("/ping")) {
    return new Response("pong", { status: 200 });
  }

  // Author preview tool: no login (external author), never indexed, hidden behind
  // a shared secret in production. Dev is open for convenience.
  if (pathname === "/blog/preview") {
    const expectedKey = process.env.BLOG_PREVIEW_KEY;
    const providedKey = request.nextUrl.searchParams.get("key");
    const isAllowed = isDevelopmentEnvironment
      ? true
      : Boolean(expectedKey) && providedKey === expectedKey;
    return isAllowed
      ? NextResponse.next()
      : new NextResponse(null, { status: 404 });
  }

  if (pathname === LANDING_V2_PATH) {
    return answerLanding(request, visitor, false);
  }

  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  // The session decides something only on these pages. Everywhere else the
  // request passes through, and the cookie is not even read.
  const isSessionDecisive =
    pathname === "/" || isAuthRoute || isProtectedRoute(pathname);

  if (!isSessionDecisive) {
    return NextResponse.next();
  }

  const sessionToken = await getToken({
    req: request,
    secret: getAuthSecret(),
    secureCookie: isSessionCookieSecure,
  });

  // A cookie can be readable and still dead: the account's token version
  // moved on (password reset, "log out everywhere"). Such a visitor is
  // anonymous here, as they are for `auth()` in the page.
  const isSessionStale =
    sessionToken !== null && !(await isSessionVersionCurrent(sessionToken));
  const token = isSessionStale ? null : sessionToken;

  const respond = (response: NextResponse): NextResponse =>
    isSessionStale ? withoutSessionCookies(request, response) : response;

  // A signed-in visitor goes from the home page to the chat, unless they are
  // previewing one of its versions.
  if (pathname === LANDING_PATH) {
    return respond(await answerLanding(request, visitor, Boolean(token)));
  }

  // Only real, session-gated routes bounce anonymous visitors to `/login`.
  // Public pages and unknown paths alike fall through to Next, which renders
  // them or returns a 404 — see PROTECTED_ROUTE_PATTERNS.
  if (!token && isProtectedRoute(pathname)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("callbackUrl", request.url);
    return respond(NextResponse.redirect(loginUrl));
  }

  // Authenticated, verified users cannot access auth routes
  if (token && isAuthRoute) {
    return NextResponse.redirect(new URL("/chat", request.url));
  }

  return respond(NextResponse.next());
};

export async function proxy(request: NextRequest) {
  const visitor = identifyVisitor(request);
  const response = await routeRequest(request, visitor);

  // A refusal (the closed blog preview) is not a page somebody saw, and the
  // `/ping` answer is a plain `Response`.
  return response instanceof NextResponse && response.status < 400
    ? withAnonymousIdCookie(visitor, response)
    : response;
}

export const config = {
  matcher: [
    "/",
    "/chat",
    "/chat/:id",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/legal/:path*",

    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - icon.png, apple-icon.png, sitemap.xml, robots.txt (metadata files)
     */
    "/((?!_next/static|_next/image|api/|images/|videos/|icon.png|apple-icon.png|sitemap.xml|robots.txt|manifest.webmanifest).*)",
  ],
};
