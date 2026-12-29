import { requireAuth } from "@/server/api/_kit/middleware";
import {
  readCallerSession,
  renewCallerSession,
} from "@/server/api/v1/auth/password/router";
import { v1 } from "@/server/api/v1/implementer";
import { getClientIp } from "@/server/http/client-ip";
import { disconnectService } from "@/server/modules/auth/external/account/disconnect-service";
import { listSignInMethods } from "@/server/modules/auth/external/account/list-sign-in-methods";
import { requestPasswordCode } from "@/server/modules/auth/external/account/request-password-code";
import { setFirstPassword } from "@/server/modules/auth/external/account/set-first-password";

export const meSignInMethodsRouter = {
  list: v1.me.signInMethods.list
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const methods = await listSignInMethods(context.principal.userId);
      // The account behind the session is gone.
      if (!methods) {
        throw errors.UNAUTHORIZED();
      }

      return {
        ...methods,
        services: methods.services.map((service) => ({
          ...service,
          connectedAt: service.connectedAt.toISOString(),
        })),
      };
    }),

  disconnect: v1.me.signInMethods.disconnect
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { status } = await disconnectService(
        context.principal.userId,
        input.provider
      );
      if (status === "unknown_service") {
        throw errors.NOT_FOUND();
      }
      if (status === "last_method") {
        throw errors.CONFLICT({ data: { reason: "last_method" } });
      }
    }),

  requestPasswordCode: v1.me.signInMethods.requestPasswordCode
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const result = await requestPasswordCode({
        userId: context.principal.userId,
        ip: getClientIp(context.request.headers),
      });

      switch (result.status) {
        case "sent":
          return { resendInSeconds: result.resendInSeconds };
        case "wait":
          throw errors.TOO_MANY_REQUESTS({
            data: { retryAfterSeconds: result.resendInSeconds },
          });
        case "too_many_letters":
          throw errors.TOO_MANY_REQUESTS({
            data: { reason: "too_many_attempts" },
          });
        case "send_failed":
          throw errors.SERVICE_UNAVAILABLE();
        case "password_already_set":
          throw errors.CONFLICT({ data: { reason: "password_already_set" } });
        case "no_account":
          throw errors.UNAUTHORIZED();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  setPassword: v1.me.signInMethods.setPassword
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const session = await readCallerSession(
        context.principal,
        context.request.headers
      );
      const result = await setFirstPassword({
        userId: context.principal.userId,
        code: input.code,
        newPassword: input.newPassword,
        ip: session.ip,
      });

      switch (result.status) {
        case "password_set":
          return await renewCallerSession(
            session,
            result.account,
            input.newPassword
          );
        case "weak_password":
        case "expired_code":
          throw errors.BAD_REQUEST({ data: { reason: result.status } });
        case "invalid_code":
          throw errors.BAD_REQUEST({
            data: {
              reason: "invalid_code",
              attemptsLeft: result.attemptsLeft,
            },
          });
        case "password_already_set":
          throw errors.CONFLICT({ data: { reason: "password_already_set" } });
        case "too_many_attempts":
          throw errors.TOO_MANY_REQUESTS({
            data: { reason: "too_many_attempts" },
          });
        case "limiter_unavailable":
          throw errors.SERVICE_UNAVAILABLE();
        case "no_account":
          throw errors.UNAUTHORIZED();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),
};
