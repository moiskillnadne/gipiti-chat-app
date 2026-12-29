import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  forbiddenError,
  notFoundError,
  serviceUnavailableError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import {
  apiKeyIdInputSchema,
  apiKeyListSchema,
  apiKeySchema,
  createApiKeyInputSchema,
  createApiKeyOutputSchema,
  updateApiKeyInputSchema,
} from "@/server/api/v1/_schemas/api-key";
import {
  apiKeyBadRequestWithReason,
  apiKeyConflictWithLimit,
  apiKeyForbiddenWithReason,
  apiKeyTooManyRequestsWithRetry,
} from "@/server/api/v1/_schemas/api-key-errors";

const API_KEYS_TAGS = ["me", "api-keys"];

const SESSION_NOTE =
  "Needs an access token or a browser session; an API key is not accepted here.";

const OWNERSHIP_NOTE =
  "404 when there is no such key, which is also the answer for another account's key and for a malformed id.";

export const meApiKeysContract = {
  list: oc
    .errors({ ...unauthorizedError })
    .route({
      method: "GET",
      path: "/me/api-keys",
      spec: callerAccess("required"),
      summary: "The caller's API keys and whether a new one may be made",
      description: [
        `Every key, newest first, revoked and expired ones included. ${SESSION_NOTE}`,
        "",
        "`access.state` says whether `POST /me/api-keys` would be accepted now. While it is `disabled` the feature is off for the account: `items` is empty and the other fields carry no keys.",
      ].join("\n"),
      tags: API_KEYS_TAGS,
    })
    .output(apiKeyListSchema),

  create: oc
    .errors({
      ...unauthorizedError,
      ...apiKeyForbiddenWithReason,
      ...apiKeyBadRequestWithReason,
      ...apiKeyConflictWithLimit,
      ...apiKeyTooManyRequestsWithRetry,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/me/api-keys",
      spec: callerAccess("required"),
      successStatus: 201,
      summary: "Make an API key",
      description: [
        `The only response that ever carries the full key (\`secret\`); it cannot be shown again. ${SESSION_NOTE}`,
        "",
        "The checks run in this order. 403 `api_keys_unavailable` (the feature is off for the account), 403 `email_not_verified`, 403 `purchase_required` (the account has paid less than 500 RUB in total, card charges minus refunds; `data.paid` and `data.required` say how much), 403 `no_balance` (the balance must be positive), 400 `invalid_name`, `invalid_spend_limit` or `invalid_expiry`, 403 `password_not_set` (the account has no password yet: set one with `POST /me/sign-in-methods/password`), 429 (too many keys made in an hour, or too many wrong passwords), 403 `invalid_password`, 409 `api_key_limit_reached` (with `data.limit`). 503 when the password limits could not be checked.",
        "",
        "A notice goes to the account's email after the response. The password is checked under the same limits as a sign-in.",
      ].join("\n"),
      tags: API_KEYS_TAGS,
    })
    .input(createApiKeyInputSchema)
    .output(createApiKeyOutputSchema),

  update: oc
    .errors({
      ...unauthorizedError,
      ...apiKeyForbiddenWithReason,
      ...apiKeyBadRequestWithReason,
      ...notFoundError,
    })
    .route({
      method: "PATCH",
      path: "/me/api-keys/{keyId}",
      spec: callerAccess("required"),
      summary: "Change an API key",
      description: [
        `Changes the fields that are present and leaves the others; \`null\` removes the limit or the expiry. A revoked or expired key cannot be changed (404). No password is needed. ${SESSION_NOTE}`,
        "",
        `403 \`api_keys_unavailable\` while the feature is off for the account. ${OWNERSHIP_NOTE}`,
      ].join("\n"),
      tags: API_KEYS_TAGS,
    })
    .input(updateApiKeyInputSchema)
    .output(apiKeySchema),

  revoke: oc
    .errors({ ...unauthorizedError, ...forbiddenError, ...notFoundError })
    .route({
      method: "DELETE",
      path: "/me/api-keys/{keyId}",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Revoke an API key",
      description: [
        `Revokes the key at once; it stays in the list as \`revoked\`. Repeating the call on a revoked key is a 204. Works while the feature is off, so a key can always be killed. ${SESSION_NOTE}`,
        "",
        OWNERSHIP_NOTE,
      ].join("\n"),
      tags: API_KEYS_TAGS,
    })
    .input(apiKeyIdInputSchema),
};
