import {
  ANONYMOUS_ID_COOKIE_NAME,
  parseAnonymousId,
} from "@/lib/analytics/anonymous-id-cookie";
import { DEVICE_COOKIE_NAME, parseDeviceId } from "@/lib/auth/device-cookie";
import {
  parseReferralCode,
  REFERRAL_COOKIE_NAME,
} from "@/lib/auth/referral-cookie";
import { UTM_COOKIE_NAME, type UtmData } from "@/lib/utm/constants";
import { getClientIp } from "@/server/http/client-ip";
import {
  decodeUtmCookieValue,
  parseUtmCookie,
} from "@/server/modules/auth/parse-utm-cookie";
import {
  getRegistrationGeoFromHeaders,
  type RegistrationGeo,
  sanitizeLanguage,
} from "@/server/modules/auth/registration-geo";

const LANGUAGE_SEPARATOR = /[,;]/;

/** What a sign-up records about where it came from, as the website's form does. */
export type RegistrationContext = {
  ip: string | null;
  utm?: UtmData;
  geo: RegistrationGeo;
  deviceId: string | null;
  anonymousId: string | null;
  referralCode: string | null;
};

export const readRegistrationContext = async ({
  headers,
  getCookie,
}: {
  headers: Headers;
  getCookie: (name: string) => string | undefined;
}): Promise<RegistrationContext> => {
  const utmCookie = getCookie(UTM_COOKIE_NAME);
  const utm = parseUtmCookie(
    utmCookie ? decodeUtmCookieValue(utmCookie) : undefined
  );
  const geo = await getRegistrationGeoFromHeaders(() =>
    Promise.resolve(headers)
  );
  // The form sends `navigator.language`; a redirect only has the header.
  const language =
    headers.get("accept-language")?.split(LANGUAGE_SEPARATOR)[0] ?? null;

  return {
    ip: getClientIp(headers),
    utm: utm ?? undefined,
    geo: { ...geo, language: sanitizeLanguage(language) },
    deviceId: parseDeviceId(getCookie(DEVICE_COOKIE_NAME)),
    anonymousId: parseAnonymousId(getCookie(ANONYMOUS_ID_COOKIE_NAME)),
    referralCode: parseReferralCode(getCookie(REFERRAL_COOKIE_NAME)),
  };
};
