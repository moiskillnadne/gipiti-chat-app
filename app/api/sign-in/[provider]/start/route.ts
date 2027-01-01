import { type NextRequest, NextResponse } from "next/server";

import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  parseDeviceId,
} from "@/lib/auth/device-cookie";
import {
  ACCOUNT_SECURITY_PATH,
  buildLinkFailurePath,
  buildLoginResultPath,
} from "@/lib/auth/external-sign-in-paths";
import { isDevelopmentEnvironment } from "@/server/env";
import { getClientIp } from "@/server/http/client-ip";
import type { AppReturn } from "@/server/modules/auth/external/app-return";
import { answerAppReturn } from "@/server/modules/auth/external/app-return-answer";
import {
  type AppSignIn,
  parseAppSignIn,
  toAppSignInError,
} from "@/server/modules/auth/external/app-sign-in";
import {
  BROWSER_COOKIE_NAME,
  BROWSER_COOKIE_OPTIONS,
} from "@/server/modules/auth/external/browser-cookie";
import {
  readSessionClaims,
  type SessionClaims,
} from "@/server/modules/auth/external/link-session";
import { parseProviderId } from "@/server/modules/auth/external/parse-provider-id";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import { startSignIn } from "@/server/modules/auth/external/start-sign-in";
import { isSessionVersionCurrent } from "@/server/modules/auth/token-version";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

const redirectWithoutTrace = (target: string): NextResponse => {
  const response = NextResponse.redirect(new URL(target, getAppOrigin()), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");

  return response;
};

/**
 * The sign-up that may follow records this cookie, so a repeat sign-up from
 * one browser gets no bonuses. `proxy.ts` sets the same one on `/register`;
 * here it covers accounts made from `/login`. Only for signing in: linking
 * makes no account, and the privacy policy says so.
 */
const withDeviceCookie = (
  request: NextRequest,
  response: NextResponse
): NextResponse => {
  if (parseDeviceId(request.cookies.get(DEVICE_COOKIE_NAME)?.value) === null) {
    response.cookies.set({
      name: DEVICE_COOKIE_NAME,
      value: crypto.randomUUID(),
      maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: !isDevelopmentEnvironment,
    });
  }

  return response;
};

/** The session asking to link a service, while it still counts. */
const readLinkingSession = async (
  headers: Headers
): Promise<SessionClaims | null> => {
  const claims = await readSessionClaims(headers);
  const isCurrent =
    claims !== null &&
    (await isSessionVersionCurrent({
      id: claims.userId,
      ver: claims.tokenVersion,
    }));

  return isCurrent ? claims : null;
};

/**
 * A request nobody made by following a link: a prefetch, a prerender, or a
 * subresource. It must not write a row or replace the browser's cookie.
 */
const isSpeculative = (headers: Headers): boolean => {
  const mode = headers.get("sec-fetch-mode");

  return (
    (mode !== null && mode !== "navigate") ||
    (headers.get("sec-purpose")?.includes("prefetch") ?? false)
  );
};

/**
 * A request of the app that cannot be read gets no redirect at all: there is
 * no address to trust, and it must never turn into a website's sign-in.
 */
const badAppRequest = (): NextResponse =>
  new NextResponse(null, {
    status: 400,
    headers: {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });

/** A start that cannot go on, as the app is told. */
const refuseApp = (
  request: NextRequest,
  redirect: string,
  result: AppReturn
): NextResponse => {
  const { body, ...init } = answerAppReturn({
    redirect,
    result,
    requestHeaders: request.headers,
  });

  return new NextResponse(body, init);
};

/** The mobile app's start, in the phone's browser. A web session is not read. */
const startForApp = async (
  request: NextRequest,
  providerName: string
): Promise<NextResponse> => {
  const provider = parseProviderId(providerName);
  const app: AppSignIn | null = parseAppSignIn(request.nextUrl.searchParams);
  // `cross-site` is not refused here: a browser may say it of an address an
  // app opened, and a foreign page gains nothing, since the code goes to the
  // app on the phone and is of no use without the starter's verifier. It may
  // restart a trip under way, since the new cookie replaces the old one:
  // accepted, a nuisance only.
  const destination = request.headers.get("sec-fetch-dest");
  if (
    !(provider && app) ||
    (destination !== null && destination !== "document") ||
    isSpeculative(request.headers)
  ) {
    return badAppRequest();
  }

  try {
    const result = await startSignIn({
      provider,
      returnTo: null,
      ip: getClientIp(request.headers),
      app,
    });
    if (result.status !== "started") {
      return refuseApp(request, app.redirect, {
        error: toAppSignInError(result.status),
      });
    }

    const response = redirectWithoutTrace(result.authorizationUrl);
    response.cookies.set(
      BROWSER_COOKIE_NAME,
      result.browserSecret,
      BROWSER_COOKIE_OPTIONS
    );

    return withDeviceCookie(request, response);
  } catch (error) {
    logSignInFailure("start", provider, error);

    return refuseApp(request, app.redirect, { error: "unavailable" });
  }
};

/** Sends the visitor to the service's consent screen. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
): Promise<NextResponse> {
  if (request.nextUrl.searchParams.get("purpose") === "app") {
    return startForApp(request, (await params).provider);
  }
  // Another site must not start a sign-in in this browser.
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    isSpeculative(request.headers)
  ) {
    return redirectWithoutTrace("/login");
  }
  const provider = parseProviderId((await params).provider);
  if (!provider) {
    return redirectWithoutTrace("/login");
  }
  const query = request.nextUrl.searchParams;
  const isLinking = query.get("purpose") === "link";

  try {
    const linkTo = isLinking ? await readLinkingSession(request.headers) : null;
    if (isLinking && !linkTo) {
      return redirectWithoutTrace(
        `/login?callbackUrl=${encodeURIComponent(ACCOUNT_SECURITY_PATH)}`
      );
    }
    const result = await startSignIn({
      provider,
      returnTo: query.get("return_to"),
      ip: getClientIp(request.headers),
      linkTo,
    });
    if (result.status !== "started") {
      return redirectWithoutTrace(
        isLinking
          ? buildLinkFailurePath("unavailable", provider)
          : buildLoginResultPath(result.status, provider)
      );
    }

    const response = redirectWithoutTrace(result.authorizationUrl);
    response.cookies.set(
      BROWSER_COOKIE_NAME,
      result.browserSecret,
      BROWSER_COOKIE_OPTIONS
    );

    return isLinking ? response : withDeviceCookie(request, response);
  } catch (error) {
    logSignInFailure("start", provider, error);

    return redirectWithoutTrace(
      isLinking
        ? buildLinkFailurePath("unavailable", provider)
        : buildLoginResultPath("unavailable", provider)
    );
  }
}
