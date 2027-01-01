import { type NextRequest, NextResponse } from "next/server";

import {
  buildLinkedPath,
  buildLinkFailurePath,
  buildLoginResultPath,
  type SignInResultCode,
} from "@/lib/auth/external-sign-in-paths";
import { REFERRAL_COOKIE_NAME } from "@/lib/auth/referral-cookie";
import {
  DEFAULT_REDIRECT_PATH,
  getSafeRedirectPath,
} from "@/lib/auth/safe-redirect-path";
import {
  SIGN_IN_RESULT_COOKIE_MAX_AGE_SECONDS,
  SIGN_IN_RESULT_COOKIE_NAME,
  type SignInResult,
  serializeSignInResult,
} from "@/lib/auth/sign-in-result-cookie";
import { UTM_COOKIE_NAME } from "@/lib/utm/constants";
import { isDevelopmentEnvironment } from "@/server/env";
import {
  type AppReturn,
  endStrayAppTrip,
} from "@/server/modules/auth/external/app-return";
import { answerAppReturn } from "@/server/modules/auth/external/app-return-answer";
import { toAppSignInError } from "@/server/modules/auth/external/app-sign-in";
import {
  BROWSER_COOKIE_NAME,
  BROWSER_COOKIE_OPTIONS,
} from "@/server/modules/auth/external/browser-cookie";
import {
  type CallbackResult,
  finishCallback,
} from "@/server/modules/auth/external/finish-callback";
import { readSessionClaims } from "@/server/modules/auth/external/link-session";
import { openExternalSession } from "@/server/modules/auth/external/open-session";
import { parseProviderId } from "@/server/modules/auth/external/parse-provider-id";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { readRegistrationContext } from "@/server/modules/auth/external/registration-context";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

// The code exchange, the profile and possibly a letter.
export const maxDuration = 60;

/** The address had a one-time code in it: it must not be kept or passed on. */
const redirectWithoutTrace = (path: string): NextResponse => {
  const response = NextResponse.redirect(new URL(path, getAppOrigin()), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");

  return response;
};

const withResult = (
  response: NextResponse,
  result: SignInResult
): NextResponse => {
  response.cookies.set({
    name: SIGN_IN_RESULT_COOKIE_NAME,
    value: serializeSignInResult(result),
    maxAge: SIGN_IN_RESULT_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    httpOnly: false,
    sameSite: "lax",
    secure: !isDevelopmentEnvironment,
  });

  return response;
};

/** Where `/login` should still take the visitor; nothing for the default. */
const toCallbackUrl = (returnTo: string | null): string | null => {
  const path = getSafeRedirectPath(returnTo, getAppOrigin());

  return path === DEFAULT_REDIRECT_PATH ? null : path;
};

const refuse = (
  code: SignInResultCode,
  provider: ExternalProviderId,
  returnTo: string | null
): NextResponse =>
  withResult(
    redirectWithoutTrace(
      buildLoginResultPath(code, provider, toCallbackUrl(returnTo))
    ),
    { outcome: code, method: provider, isNewAccount: false }
  );

/** A `__Host-` cookie is only deleted with the attributes it was set with. */
const withoutBrowserCookie = (response: NextResponse): NextResponse => {
  response.cookies.set(BROWSER_COOKIE_NAME, "", {
    ...BROWSER_COOKIE_OPTIONS,
    maxAge: 0,
  });

  return response;
};

/** The attribution and the invite have done their work. */
const withoutSignUpCookies = (response: NextResponse): NextResponse => {
  response.cookies.delete(UTM_COOKIE_NAME);
  response.cookies.delete(REFERRAL_COOKIE_NAME);

  return response;
};

const toApp = (
  request: NextRequest,
  redirect: string,
  result: AppReturn
): NextResponse => {
  const { body, ...init } = answerAppReturn({
    redirect,
    result,
    serviceReturnHeaders: request.headers,
  });

  return new NextResponse(body, init);
};

/**
 * The end of a trip the mobile app started: the result and nothing else. No
 * web session, no cookie that signs in.
 */
const answerApp = (
  request: NextRequest,
  result: CallbackResult,
  appRedirect: string
): NextResponse | null => {
  if (result.status === "signed_in") {
    const response = withoutBrowserCookie(
      toApp(request, appRedirect, { code: result.ticket })
    );

    return result.isNewAccount ? withoutSignUpCookies(response) : response;
  }
  if (result.status === "failed") {
    return withoutBrowserCookie(
      toApp(request, appRedirect, { error: toAppSignInError(result.code) })
    );
  }

  // The code step goes on in this browser, on the website's pages.
  return null;
};

/**
 * A return that was refused before its attempt was read (a repeated or expired
 * `state`, another browser, a service switched off): when that `state` is of an
 * app's trip, the trip ends and the app is told. Any other stays on the website.
 */
const answerStrayApp = async (
  request: NextRequest,
  result: CallbackResult
): Promise<NextResponse | null> => {
  if (result.appRedirect) {
    return null;
  }
  if (result.status !== "failed" && result.status !== "link_failed") {
    return null;
  }
  const { code } = result;
  if (code !== "expired" && code !== "unavailable") {
    return null;
  }
  const appRedirect = await endStrayAppTrip(
    request.nextUrl.searchParams.get("state")
  );

  return appRedirect ? toApp(request, appRedirect, { error: code }) : null;
};

const answer = async (
  request: NextRequest,
  result: CallbackResult,
  provider: ExternalProviderId
): Promise<NextResponse> => {
  const appResponse = result.appRedirect
    ? answerApp(request, result, result.appRedirect)
    : null;
  if (appResponse) {
    return appResponse;
  }
  if (result.status === "failed") {
    return refuse(result.code, provider, result.returnTo);
  }
  if (result.status === "linked") {
    return withoutBrowserCookie(
      redirectWithoutTrace(buildLinkedPath(provider))
    );
  }
  if (result.status === "link_failed") {
    const response = redirectWithoutTrace(
      buildLinkFailurePath(result.code, provider)
    );

    // A stray return (an old tab) must not end the attempt the cookie holds.
    return result.code === "expired"
      ? response
      : withoutBrowserCookie(response);
  }
  if (result.status === "code_needed") {
    const response = redirectWithoutTrace(result.page);
    if (result.browserSecret) {
      response.cookies.set(
        BROWSER_COOKIE_NAME,
        result.browserSecret,
        BROWSER_COOKIE_OPTIONS
      );
    }

    return response;
  }
  if (!(await openExternalSession(result.ticket, provider))) {
    return refuse("unavailable", provider, result.returnTo);
  }

  const { isNewAccount } = result;
  // Checked again: the stored value is only as good as the check that stored it.
  const response = withResult(
    redirectWithoutTrace(getSafeRedirectPath(result.returnTo, getAppOrigin())),
    { outcome: "success", method: provider, isNewAccount }
  );
  withoutBrowserCookie(response);
  return isNewAccount ? withoutSignUpCookies(response) : response;
};

/**
 * Where a service's consent screen sends the visitor back. The page only gets
 * a code of ours in its address, never anything the service wrote.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
): Promise<NextResponse> {
  const provider = parseProviderId((await params).provider);
  if (!provider) {
    return redirectWithoutTrace("/login");
  }

  try {
    const query = request.nextUrl.searchParams;
    const result = await finishCallback({
      provider,
      state: query.get("state"),
      code: query.get("code"),
      deviceId: query.get("device_id"),
      error: query.get("error"),
      browserSecret: request.cookies.get(BROWSER_COOKIE_NAME)?.value,
      session: await readSessionClaims(request.headers),
      context: await readRegistrationContext({
        headers: request.headers,
        getCookie: (name) => request.cookies.get(name)?.value,
      }),
    });

    return (
      (await answerStrayApp(request, result)) ??
      (await answer(request, result, provider))
    );
  } catch (error) {
    logSignInFailure("callback", provider, error);

    return redirectWithoutTrace(buildLoginResultPath("unavailable", provider));
  }
}
