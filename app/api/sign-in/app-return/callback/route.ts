import { type NextRequest, NextResponse } from "next/server";

import { resolveAppReturn } from "@/server/modules/auth/external/app-return";
import {
  APP_RETURN_COOKIE_NAME,
  APP_RETURN_COOKIE_OPTIONS,
  BROWSER_COOKIE_NAME,
  BROWSER_COOKIE_OPTIONS,
} from "@/server/modules/auth/external/browser-cookie";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

const redirectWithoutTrace = (target: string): NextResponse => {
  const response = NextResponse.redirect(new URL(target, getAppOrigin()), 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");

  return response;
};

/**
 * Where the code page of the website sends the browser of the mobile app's
 * attempt: a 303 to the app. It answers only for such an attempt; anyone else
 * goes to `/login`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const value = request.cookies.get(APP_RETURN_COOKIE_NAME)?.value;
    const target = await resolveAppReturn({
      browserSecret: request.cookies.get(BROWSER_COOKIE_NAME)?.value,
      value,
    });
    if (!target) {
      return redirectWithoutTrace("/login");
    }

    const response = redirectWithoutTrace(target);
    if (!value) {
      return response;
    }
    // Both have done their work: the code is sent once.
    response.cookies.set(APP_RETURN_COOKIE_NAME, "", {
      ...APP_RETURN_COOKIE_OPTIONS,
      maxAge: 0,
    });
    response.cookies.set(BROWSER_COOKIE_NAME, "", {
      ...BROWSER_COOKIE_OPTIONS,
      maxAge: 0,
    });

    return response;
  } catch (error) {
    logSignInFailure("app-return", null, error);

    return redirectWithoutTrace("/login");
  }
}
