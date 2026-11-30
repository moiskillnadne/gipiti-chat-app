import { getTranslations } from "@/lib/i18n/translate";
import { requireAuth } from "@/server/api/_kit/middleware";
import {
  toPaymentIntentDto,
  toPaymentIntentStatusDto,
} from "@/server/api/v1/_mappers/payment-intent";
import { v1 } from "@/server/api/v1/implementer";
import { isTopupEnabled } from "@/server/flags";
import { getCloudPaymentsPublicId } from "@/server/integrations/cloudpayments/cloudpayments-config";
import { createPaymentIntent } from "@/server/modules/payments/create-payment-intent";
import { getPaymentIntentStatus } from "@/server/modules/payments/get-payment-intent-status";
import { isValidIdempotencyKey } from "@/server/modules/payments/payment-intent-policy";

/** Where the top-up dialog's texts are translated. */
const TOPUP_TEXT_NAMESPACE = "auth.subscription.balance.topup";

export const paymentIntentsRouter = {
  create: v1.paymentIntents.create
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const idempotencyKey = input.headers["idempotency-key"];
      if (idempotencyKey === undefined || idempotencyKey === "") {
        throw errors.BAD_REQUEST({
          data: { reason: "idempotency_key_required" },
        });
      }
      if (!isValidIdempotencyKey(idempotencyKey)) {
        throw errors.BAD_REQUEST({
          data: { reason: "idempotency_key_invalid" },
        });
      }

      // Read first: an unset variable is a 500 before any row is inserted
      // or counted toward the limit.
      const publicId = getCloudPaymentsPublicId();
      const { userId } = context.principal;
      const { body } = input;
      const result = await createPaymentIntent({
        userId,
        idempotencyKey,
        request:
          body.kind === "subscription"
            ? { kind: "subscription", planCode: body.planCode }
            : { kind: "topup", amountMinor: body.amountMinor },
        // Evaluated for this user explicitly: a bearer caller has no cookie.
        isTopupEnabled:
          body.kind === "topup"
            ? await isTopupEnabled.run({ identify: { user: { id: userId } } })
            : false,
      });

      switch (result.status) {
        case "ready": {
          const translate = await getTranslations(TOPUP_TEXT_NAMESPACE);

          return toPaymentIntentDto({
            view: result.view,
            publicId,
            topupDescription: translate("title"),
          });
        }
        case "idempotency_key_mismatch":
        case "idempotency_key_spent":
        case "already_subscribed":
          throw errors.CONFLICT({ data: { reason: result.status } });
        case "invalid_plan":
          throw errors.BAD_REQUEST({ data: { reason: "invalid_plan" } });
        case "invalid_amount":
          throw errors.BAD_REQUEST({
            data: {
              reason: "invalid_amount",
              min: result.min,
              max: result.max,
            },
          });
        case "topup_unavailable":
        case "subscription_required":
          throw errors.FORBIDDEN({ data: { reason: result.status } });
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS({
            data: { retryAfterSeconds: result.retryAfterSeconds },
          });
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  get: v1.paymentIntents.get
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await getPaymentIntentStatus({
        userId: context.principal.userId,
        intentId: input.intentId,
      });

      switch (result.result) {
        case "found":
          return toPaymentIntentStatusDto(result);
        case "not_found":
          throw errors.NOT_FOUND();
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS({
            data: { retryAfterSeconds: result.retryAfterSeconds },
          });
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),
};
