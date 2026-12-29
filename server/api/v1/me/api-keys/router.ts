import { after } from "next/server";

import { requireAuth } from "@/server/api/_kit/middleware";
import { toApiKeyDto, toApiKeyListDto } from "@/server/api/v1/_mappers/api-key";
import { v1 } from "@/server/api/v1/implementer";
import { isApiKeysEnabled } from "@/server/flags";
import { getClientIp } from "@/server/http/client-ip";
import { getApiKeyAccess } from "@/server/modules/api-keys/get-api-key-access";
import { getApiKeySpendThisMonth } from "@/server/modules/api-keys/get-api-key-spend";
import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";
import { issueApiKey } from "@/server/modules/api-keys/issue-api-key";
import { listApiKeys } from "@/server/modules/api-keys/list-api-keys";
import {
  API_KEY_REVOCATION_REASONS,
  MAX_ACTIVE_API_KEYS,
} from "@/server/modules/api-keys/policy";
import { revokeApiKey } from "@/server/modules/api-keys/revoke-api-key";
import { updateApiKey } from "@/server/modules/api-keys/update-api-key";
import { sendApiKeyCreatedEmail } from "@/server/modules/email/send-api-key-created";

/**
 * The flag for this user, evaluated explicitly: a bearer caller has no
 * cookie for the flag SDK to read.
 */
const isApiKeysEnabledFor = (userId: string): Promise<boolean> =>
  isApiKeysEnabled.run({ identify: { user: { id: userId } } });

const toDateOrNullable = (
  value: string | null | undefined
): Date | null | undefined =>
  value === undefined || value === null ? value : new Date(value);

const sendNoticeAndSwallowFailure = async (
  notice: Parameters<typeof sendApiKeyCreatedEmail>[0]
): Promise<void> => {
  try {
    await sendApiKeyCreatedEmail(notice);
  } catch (error) {
    // The notice is a courtesy; it must never break or outlive the request.
    console.error("Could not send the new API key notice", error);
  }
};

/**
 * Sends the "new API key" notice after the response, so a slow mail service
 * cannot hold back the one response that carries the secret. Never throws.
 */
const sendNoticeAfterResponse = (
  notice: Parameters<typeof sendApiKeyCreatedEmail>[0]
): void => {
  try {
    after(() => sendNoticeAndSwallowFailure(notice));
  } catch {
    // `after()` throws outside a request scope (a script, a test): the send
    // is not awaited and cannot reject.
    sendNoticeAndSwallowFailure(notice);
  }
};

export const meApiKeysRouter = {
  list: v1.me.apiKeys.list
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const { userId } = context.principal;
      const access = await getApiKeyAccess({
        userId,
        isEnabled: await isApiKeysEnabledFor(userId),
      });

      // The account behind the session is gone.
      if (!access) {
        throw errors.UNAUTHORIZED();
      }

      // While the feature is off nothing is revealed, not even old keys.
      const keys = access.state === "disabled" ? [] : await listApiKeys(userId);
      const spentByKeyId = await getApiKeySpendThisMonth(
        keys.map((key) => key.id)
      );

      return toApiKeyListDto({
        state: access.state,
        payments: access.payments,
        currencyCode: access.currencyCode,
        keys,
        spentByKeyId,
        maxKeys: MAX_ACTIVE_API_KEYS,
        baseUrl: getPublicApiBaseUrl(),
        now: new Date(),
      });
    }),

  create: v1.me.apiKeys.create
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      const result = await issueApiKey({
        userId,
        isEnabled: await isApiKeysEnabledFor(userId),
        ip: getClientIp(context.request.headers),
        password: input.password,
        name: input.name,
        spendLimitMinor: input.spendLimitMinor ?? null,
        expiresAt: toDateOrNullable(input.expiresAt) ?? null,
        shouldAnswerErrorsAsText: input.answerErrorsAsText,
      });

      switch (result.kind) {
        case "issued":
          sendNoticeAfterResponse(result.notice);

          return {
            key: toApiKeyDto({
              row: result.apiKey,
              currencyCode: result.currencyCode,
              spentMinor: 0,
              now: new Date(),
            }),
            secret: result.secret,
          };
        case "unavailable":
          throw errors.FORBIDDEN({ data: { reason: "api_keys_unavailable" } });
        case "purchase_required":
          throw errors.FORBIDDEN({
            data: {
              reason: "purchase_required",
              paid: result.paid,
              required: result.required,
            },
          });
        case "email_not_verified":
        case "no_balance":
        case "password_not_set":
        case "invalid_password":
          throw errors.FORBIDDEN({ data: { reason: result.kind } });
        case "rate_limited":
          throw errors.TOO_MANY_REQUESTS(
            result.retryAfterSeconds === null
              ? undefined
              : { data: { retryAfterSeconds: result.retryAfterSeconds } }
          );
        case "limiter_unavailable":
          throw errors.SERVICE_UNAVAILABLE();
        case "limit_reached":
          throw errors.CONFLICT({
            data: { reason: "api_key_limit_reached", limit: result.limit },
          });
        case "invalid_input":
          throw errors.BAD_REQUEST({ data: { reason: result.error } });
        case "user_not_found":
          throw errors.UNAUTHORIZED();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  update: v1.me.apiKeys.update
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      if (!(await isApiKeysEnabledFor(userId))) {
        throw errors.FORBIDDEN({ data: { reason: "api_keys_unavailable" } });
      }

      const result = await updateApiKey({
        userId,
        keyId: input.keyId,
        name: input.name,
        spendLimitMinor: input.spendLimitMinor,
        expiresAt: toDateOrNullable(input.expiresAt),
        shouldAnswerErrorsAsText: input.answerErrorsAsText,
      });

      switch (result.kind) {
        case "updated": {
          const access = await getApiKeyAccess({ userId, isEnabled: true });
          const spentByKeyId = await getApiKeySpendThisMonth([
            result.apiKey.id,
          ]);

          return toApiKeyDto({
            row: result.apiKey,
            currencyCode: access?.currencyCode ?? null,
            spentMinor: spentByKeyId.get(result.apiKey.id) ?? 0,
            now: new Date(),
          });
        }
        case "not_found":
          throw errors.NOT_FOUND();
        case "invalid_input":
          throw errors.BAD_REQUEST({ data: { reason: result.error } });
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  // Allowed while the feature is off: a key must always be killable.
  revoke: v1.me.apiKeys.revoke
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await revokeApiKey({
        userId: context.principal.userId,
        keyId: input.keyId,
        reason: API_KEY_REVOCATION_REASONS.user,
      });

      if (result.kind === "not_found") {
        throw errors.NOT_FOUND();
      }
    }),
};
