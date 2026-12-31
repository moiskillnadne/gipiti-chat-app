import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  serviceUnavailableError,
  unauthorizedError,
} from "@/server/api/_kit/common-errors";
import {
  accountDeletionForbiddenError,
  balanceChangedError,
  deleteAccountInputSchema,
  deletionUnavailableError,
  passwordRequiredError,
  subscriptionNotCancelledError,
} from "@/server/api/v1/_schemas/account-deletion";
import { tooManyRequestsWithRetry } from "@/server/api/v1/_schemas/auth-errors";

const TAGS = ["me"];

export const meDeletionContract = {
  requestCode: oc
    .errors({
      ...unauthorizedError,
      ...accountDeletionForbiddenError,
      ...passwordRequiredError,
      ...tooManyRequestsWithRetry,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/me/deletion/code",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Email a code for deleting an account without a password",
      description:
        "403 `account_deletion_unavailable` while the feature is off for the account. Only for an account without a password (409 `password_required`). The code is good for 30 minutes and 5 checks. 429 with `retryAfterSeconds` within a minute of the last code, and with `reason: too_many_attempts` when no more letters may be sent for now; 503 when the letter could not be sent.",
      tags: TAGS,
    }),

  create: oc
    .errors({
      ...unauthorizedError,
      ...accountDeletionForbiddenError,
      ...balanceChangedError,
      ...subscriptionNotCancelledError,
      ...tooManyRequestsWithRetry,
      ...deletionUnavailableError,
    })
    .route({
      method: "POST",
      path: "/me/deletion",
      spec: callerAccess("required"),
      successStatus: 204,
      summary: "Delete the caller's account for good",
      description: [
        "Immediate and cannot be undone. **The whole remainder of the balance is forfeited, paid money included, and is not returned**: show the exact amount from `GET /me/billing/balance`, have the user confirm it and send it as `expectedForfeitMinor`. When the balance is above zero and the number is missing or lower than the real remainder, 409 `balance_changed` with the current amount in `data.balance`: show it and ask again. The subscription is cancelled, chats, files, projects, memory and API keys are deleted, every session ends (this one too) and connected services are disconnected. Payment records are kept.",
        "",
        "Send `password`, or `code` from `POST /me/deletion/code` for an account without a password. 403 `invalid_password` or `invalid_code`; 429 after too many wrong attempts; 503 when the limits could not be checked, or with `data.reason: try_later` when the deletion could not finish in time (nothing was deleted). 502 `subscription_not_cancelled` when the payment provider did not confirm that no more charges will come: the account is not deleted, try again. A 409, a 502 or a 503 `try_later` that comes after the proof was accepted may follow a cancelled renewal of the subscription; nothing else is changed by a refused deletion.",
      ].join("\n"),
      tags: TAGS,
    })
    .input(deleteAccountInputSchema),
};
