import { after } from "next/server";

import { requireAuth } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { getClientIp } from "@/server/http/client-ip";
import { readAccountDeletionFlag } from "@/server/http/read-account-deletion-flag";
import { finishDeletion } from "@/server/modules/account-deletion/after-deletion";
import { deleteAccount } from "@/server/modules/account-deletion/delete-account";
import { requestDeletionCode } from "@/server/modules/account-deletion/request-deletion-code";

/** The last letter and the second sweep, after the response. */
const finishAfterResponse = (
  input: Parameters<typeof finishDeletion>[0]
): void => {
  try {
    after(() => finishDeletion(input));
  } catch {
    // `after()` throws outside a request scope (a script, a test).
    finishDeletion(input).catch((error: unknown) => {
      console.error("[account-deletion] not finished", {
        userId: input.userId,
        errorName: error instanceof Error ? error.name : "unknown",
      });
    });
  }
};

export const meDeletionRouter = {
  requestCode: v1.me.deletion.requestCode
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const { userId } = context.principal;
      if (!(await readAccountDeletionFlag(userId))) {
        throw errors.FORBIDDEN({
          data: { reason: "account_deletion_unavailable" },
        });
      }

      const result = await requestDeletionCode({
        userId,
        ip: getClientIp(context.request.headers),
      });

      switch (result.status) {
        case "sent":
          return;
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
        case "password_required":
          throw errors.CONFLICT({ data: { reason: "password_required" } });
        case "no_account":
          throw errors.UNAUTHORIZED();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  create: v1.me.deletion.create
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      if (!(await readAccountDeletionFlag(userId))) {
        throw errors.FORBIDDEN({
          data: { reason: "account_deletion_unavailable" },
        });
      }

      const result = await deleteAccount({
        userId,
        proof:
          input.password === undefined
            ? { code: input.code ?? "" }
            : { password: input.password },
        expectedForfeitMinor: input.expectedForfeitMinor,
        ip: getClientIp(context.request.headers),
      });

      switch (result.kind) {
        case "deleted":
          finishAfterResponse({ userId, email: result.email });
          return;
        case "invalid_password":
        case "invalid_code":
          throw errors.FORBIDDEN({ data: { reason: result.kind } });
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS();
        case "limiter_unavailable":
          throw errors.SERVICE_UNAVAILABLE();
        case "subscription_not_cancelled":
          throw errors.UPSTREAM_ERROR({ data: { reason: result.kind } });
        case "balance_changed":
          throw errors.CONFLICT({
            data: { reason: result.kind, balance: result.current },
          });
        case "busy":
          throw errors.SERVICE_UNAVAILABLE({ data: { reason: "try_later" } });
        case "account_changed":
          throw errors.UNAUTHORIZED();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),
};
