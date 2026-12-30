import { getToken } from "next-auth/jwt";

import { isDevelopmentEnvironment } from "@/server/env";
import { sessionCookieNamesAmong } from "@/server/http/session-cookie";
import { getAuthSecret } from "@/server/modules/auth/secret";

/** Auth.js marks its cookies `Secure` everywhere but in local development. */
const isSessionCookieSecure = !isDevelopmentEnvironment;

/**
 * How old a session cookie gets before a read renews it. Auth.js has the same
 * number, `session.updateAge`, but applies it to database sessions only.
 */
const SESSION_RENEWAL_AGE_SECONDS = 24 * 60 * 60;

type ParsedSetCookie = { header: string; name: string; value: string };

const parseSetCookie = (header: string): ParsedSetCookie => {
  const [pair] = header.split(";", 1);
  const separatorIndex = pair.indexOf("=");

  return {
    header,
    name: pair.slice(0, separatorIndex),
    value: pair.slice(separatorIndex + 1),
  };
};

/**
 * Takes the session cookie out of an answer to `GET /api/auth/session`, unless
 * the session is live and its cookie is over a day old.
 *
 * Auth.js writes that cookie on every read: it signs a live session anew and
 * deletes the cookie of an ended one. Answers can arrive out of order, so a
 * read that left just before a password change would, answered after it, put
 * the ended session back over the new one or delete the new one. Either signs
 * the user out. An ended session needs no deleting: it is refused wherever it
 * is presented.
 *
 * The one read a day that renews the cookie can still lose this race.
 */
export const withoutLateSessionCookie = async (
  request: Request,
  response: Response
): Promise<Response> => {
  const token = await getToken({
    req: request,
    secret: getAuthSecret(),
    secureCookie: isSessionCookieSecure,
  });

  // Nothing readable was sent; Auth.js clears a broken cookie.
  if (token === null) {
    return response;
  }

  const setCookies = response.headers.getSetCookie().map(parseSetCookie);
  const sessionCookieNames = sessionCookieNamesAmong(
    setCookies.map(({ name }) => name),
    isSessionCookieSecure
  );
  const isSessionCookie = ({ name }: ParsedSetCookie): boolean =>
    sessionCookieNames.includes(name);

  const isLive = setCookies.some(
    (cookie) => isSessionCookie(cookie) && cookie.value !== ""
  );
  const issuedAt = typeof token.iat === "number" ? token.iat : 0;
  const ageSeconds = Date.now() / 1000 - issuedAt;
  if (isLive && ageSeconds >= SESSION_RENEWAL_AGE_SECONDS) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("set-cookie");
  for (const cookie of setCookies) {
    if (!isSessionCookie(cookie)) {
      headers.append("set-cookie", cookie.header);
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
