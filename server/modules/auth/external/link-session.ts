import { getToken } from "next-auth/jwt";

import type { SignInAttempt } from "@/server/db/schema";
import { isDevelopmentEnvironment } from "@/server/env";
import { getAuthSecret } from "@/server/modules/auth/secret";

export type SessionClaims = {
  userId: string;
  /** The token version the web session was issued under. */
  tokenVersion: number;
};

/**
 * What the request's session cookie says, its token version included, which
 * `auth()` does not give out. Whether the account still has that version is
 * the caller's to check, under a lock where it matters.
 */
export const readSessionClaims = async (
  headers: Headers
): Promise<SessionClaims | null> => {
  const token = await getToken({
    req: { headers },
    secret: getAuthSecret(),
    secureCookie: !isDevelopmentEnvironment,
  });

  return token?.id ? { userId: token.id, tokenVersion: token.ver ?? 0 } : null;
};

export const isSessionOfAttempt = (
  session: SessionClaims | null,
  { userId, accountTokenVersion }: SignInAttempt
): boolean =>
  session !== null &&
  session.userId === userId &&
  session.tokenVersion === accountTokenVersion;
