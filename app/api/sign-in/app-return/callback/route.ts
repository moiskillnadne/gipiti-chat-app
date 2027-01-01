import { type NextRequest, NextResponse } from "next/server";

import { resolveAppReturn } from "@/server/modules/auth/external/app-return";
import {
  type AppReturnAnswer,
  answerAppReturn,
  answerSignInPage,
} from "@/server/modules/auth/external/app-return-answer";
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

const toResponse = ({ body, ...init }: AppReturnAnswer): NextResponse =>
  new NextResponse(body, init);

/**
 * Where the code page of the website sends the browser of the mobile app's
 * attempt: back to the app. It answers only for such an attempt. A browser
 * with no attempt at all (a reload after the result has gone) reads where a
 * sign-in starts; anyone else goes to `/login`.
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const value = request.cookies.get(APP_RETURN_COOKIE_NAME)?.value;
    const browserSecret = request.cookies.get(BROWSER_COOKIE_NAME)?.value;
    const target = await resolveAppReturn({ browserSecret, value });
    if (!target) {
      return browserSecret
        ? redirectWithoutTrace("/login")
        : toResponse(answerSignInPage(null));
    }

    const response = toResponse(
      answerAppReturn({ ...target, requestHeaders: request.headers })
    );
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
