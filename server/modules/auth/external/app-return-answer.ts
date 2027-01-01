import { ANDROID_SIGN_IN_URL } from "@/lib/app-links/android-app";
import type { AppReturn } from "@/server/modules/auth/external/app-return";
import {
  renderSignInPage,
  SIGN_IN_PAGE_HEADERS,
  toAppIntentUrl,
} from "@/server/modules/auth/external/app-return-page";

// How every step of an app's trip answers with its result. A browser that
// refuses an `intent://` redirect leaves the person with nothing and the result
// gone, so only the service's callback, which follows a press at the service,
// tries one.

/** The parts of a response; the routes make their own from them. */
export type AppReturnAnswer = {
  status: number;
  headers: Record<string, string>;
  body: string | null;
};

/** The brand as `Sec-CH-UA` lists it: `"Google Chrome";v="131"`. */
const GOOGLE_CHROME_BRAND = /(?:^|,)\s*"Google Chrome";\s*v="\d+"\s*(?:,|$)/;

/**
 * Google Chrome follows a 303 to an `intent://` address by itself. Told by the
 * two client hints it always sends over https; any doubt means "no", and the
 * browser gets the page with a button.
 */
const isChromeOnAndroid = (headers: Headers): boolean =>
  headers.get("sec-ch-ua-platform") === '"Android"' &&
  GOOGLE_CHROME_BRAND.test(headers.get("sec-ch-ua") ?? "");

const redirectTo = (location: string): AppReturnAnswer => ({
  status: 303,
  headers: {
    Location: location,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  },
  body: null,
});

/** The page itself, at the address that was asked for. */
export const answerSignInPage = (
  result: AppReturn | null
): AppReturnAnswer => ({
  status: 200,
  headers: { ...SIGN_IN_PAGE_HEADERS },
  body: renderSignInPage(result),
});

/**
 * The Android app names our https address, but nothing is ever sent there:
 * another app on the phone may receive it. iOS is returned to its scheme.
 * `redirect` must come from `parseAppSignIn` or `readAppAttempt`.
 */
export const answerAppReturn = ({
  redirect,
  result,
  serviceReturnHeaders,
}: {
  redirect: string;
  result: AppReturn;
  /** Only of the service's callback: the one step that may redirect Android. */
  serviceReturnHeaders?: Headers;
}): AppReturnAnswer => {
  if (redirect !== ANDROID_SIGN_IN_URL) {
    return redirectTo(`${redirect}?${new URLSearchParams(result).toString()}`);
  }

  return serviceReturnHeaders && isChromeOnAndroid(serviceReturnHeaders)
    ? redirectTo(toAppIntentUrl(result))
    : answerSignInPage(result);
};
