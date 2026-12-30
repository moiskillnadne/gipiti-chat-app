import type { z } from "zod/v4";

import { requireAuth } from "@/server/api/_kit/middleware";
import { toTokenPairDto } from "@/server/api/v1/_mappers/auth";
import type { changePasswordOutputSchema } from "@/server/api/v1/_schemas/auth";
import { v1 } from "@/server/api/v1/implementer";
import { getClientIp } from "@/server/http/client-ip";
import { getRateLimitResetSeconds } from "@/server/http/rate-limit";
import type { Account } from "@/server/modules/auth/account";
import { changePassword } from "@/server/modules/auth/change-password";
import { renewCookieSession } from "@/server/modules/auth/cookie-session";
import { requestPasswordReset } from "@/server/modules/auth/request-password-reset";
import { resetPassword } from "@/server/modules/auth/reset-password";
import {
  issueTokenPair,
  listSessions,
  type SessionClient,
  type TokenPair,
} from "@/server/modules/auth/sessions";

/** Recorded for a session whose predecessor could not be found. */
const UNKNOWN_PLATFORM = "unknown";

/**
 * What the caller's current session says about its client, read before the
 * password change ends that session, to open its successor with.
 */
const clientOfSession = async (
  userId: string,
  sessionId: string
): Promise<SessionClient> => {
  const sessions = await listSessions(userId);
  const current = sessions.find((session) => session.id === sessionId);

  return {
    platform: current?.platform ?? UNKNOWN_PLATFORM,
    deviceName: current?.deviceName ?? undefined,
    appVersion: current?.appVersion ?? undefined,
  };
};

/**
 * `issueTokenPair` for a moment when a failure must not fail the request:
 * null instead of a throw.
 */
const issueTokenPairSafely = async (
  input: Parameters<typeof issueTokenPair>[0]
): Promise<TokenPair | null> => {
  try {
    return await issueTokenPair(input);
  } catch (error) {
    console.error("[password/change] could not open a new session:", error);
    return null;
  }
};

/** How a caller is signed in again after its password changed. */
export type CallerSession = {
  /** Null for a browser, which gets a cookie. */
  client: SessionClient | null;
  ip: string | null;
};

/** Read before the change that ends the caller's session. */
export const readCallerSession = async (
  { userId, sessionId }: { userId: string; sessionId: string | null },
  headers: Headers
): Promise<CallerSession> => ({
  client: sessionId === null ? null : await clientOfSession(userId, sessionId),
  ip: getClientIp(headers),
});

/**
 * The change ended every session of the account, the caller's own included.
 * The caller proved who they are, so they get a new one of the kind they came
 * with. The password is changed for good by now: whatever happens to the new
 * session, the answer is 200, and `sessionRenewed` says whether the caller is
 * still signed in.
 */
export const renewCallerSession = async (
  { client, ip }: CallerSession,
  account: Account,
  newPassword: string
): Promise<z.infer<typeof changePasswordOutputSchema>> => {
  if (client === null) {
    const isCookieRenewed = await renewCookieSession({
      email: account.email,
      password: newPassword,
    });

    return { tokens: null, sessionRenewed: isCookieRenewed };
  }

  const tokens = await issueTokenPairSafely({
    userId: account.id,
    tokenVersion: account.tokenVersion,
    client,
    ip,
  });

  return {
    tokens: tokens ? toTokenPairDto(tokens) : null,
    sessionRenewed: tokens !== null,
  };
};

export const passwordRouter = {
  forgot: v1.auth.password.forgot.handler(async ({ input, errors }) => {
    const result = await requestPasswordReset({ email: input.email });

    switch (result.status) {
      case "rate_limited":
        throw errors.TOO_MANY_REQUESTS({
          data: {
            retryAfterSeconds: getRateLimitResetSeconds(result.resetAt),
          },
        });
      case "limiter_unavailable":
        throw errors.SERVICE_UNAVAILABLE();
      case "sent":
      case "unknown_user":
      case "send_failed":
        // One answer for all three. A different answer when the mail could
        // not be sent would say that the address has an account; the
        // service has logged the failure.
        return;
      default: {
        const unhandled: never = result;
        throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
      }
    }
  }),

  reset: v1.auth.password.reset.handler(async ({ input, errors }) => {
    const result = await resetPassword({
      token: input.token,
      password: input.password,
    });

    if (result.status !== "password_reset") {
      throw errors.BAD_REQUEST({ data: { reason: result.status } });
    }
  }),

  change: v1.auth.password.change
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const session = await readCallerSession(
        context.principal,
        context.request.headers
      );

      const result = await changePassword({
        userId: context.principal.userId,
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        ip: session.ip,
      });

      switch (result.status) {
        case "password_changed":
          break;
        case "weak_password":
          throw errors.BAD_REQUEST({ data: { reason: "weak_password" } });
        case "no_password":
          throw errors.BAD_REQUEST({ data: { reason: "password_not_set" } });
        case "invalid_credentials":
          throw errors.UNAUTHORIZED({
            data: { reason: "invalid_credentials" },
          });
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS();
        case "limiter_unavailable":
          throw errors.SERVICE_UNAVAILABLE();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }

      return await renewCallerSession(
        session,
        result.account,
        input.newPassword
      );
    }),
};
