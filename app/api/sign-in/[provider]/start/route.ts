import { type NextRequest, NextResponse } from "next/server";

import {
  DEVICE_COOKIE_MAX_AGE_SECONDS,
  DEVICE_COOKIE_NAME,
  parseDeviceId,
} from "@/lib/auth/device-cookie";
import { buildLoginResultPath } from "@/lib/auth/external-sign-in-paths";
import { isDevelopmentEnvironment } from "@/server/env";
import { getClientIp } from "@/server/http/client-ip";
import {
  BROWSER_COOKIE_NAME,
  BROWSER_COOKIE_OPTIONS,
} from "@/server/modules/auth/external/browser-cookie";
import { parseProviderId } from "@/server/modules/auth/external/parse-provider-id";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import { startSignIn } from "@/server/modules/auth/external/start-sign-in";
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

/** Sends the visitor to the service's consent screen. */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
): Promise<NextResponse> {
  // Another site must not start a sign-in in this browser.
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return redirectWithoutTrace("/login");
  }
  const provider = parseProviderId((await params).provider);
  if (!provider) {
    return redirectWithoutTrace("/login");
  }
  const query = request.nextUrl.searchParams;
  // Linking from the account is not served yet.
  if (query.get("purpose") === "link") {
    return redirectWithoutTrace(
      `/account/security?failed=unavailable&via=${provider}`
    );
  }

  try {
    const result = await startSignIn({
      provider,
      returnTo: query.get("return_to"),
      ip: getClientIp(request.headers),
    });
    if (result.status !== "started") {
      return redirectWithoutTrace(
        buildLoginResultPath(result.status, provider)
      );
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

    return redirectWithoutTrace(buildLoginResultPath("unavailable", provider));
  }
}
