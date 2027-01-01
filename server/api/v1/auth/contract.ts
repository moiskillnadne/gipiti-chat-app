import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import {
  forbiddenError,
  serviceUnavailableError,
  tooManyRequestsError,
} from "@/server/api/_kit/common-errors";
import {
  loginInputSchema,
  loginOutputSchema,
  refreshInputSchema,
  refreshOutputSchema,
  registerInputSchema,
  registerOutputSchema,
} from "@/server/api/v1/_schemas/auth";
import {
  badRequestWithReason,
  conflictWithReason,
  forbiddenWithReason,
  tooManyRequestsWithRetry,
  unauthorizedWithReason,
} from "@/server/api/v1/_schemas/auth-errors";
import { emailVerificationContract } from "@/server/api/v1/auth/email-verification/contract";
import { externalSignInContract } from "@/server/api/v1/auth/external/contract";
import { passwordContract } from "@/server/api/v1/auth/password/contract";
import { authSessionsContract } from "@/server/api/v1/auth/sessions/contract";

const AUTH_TAGS = ["auth"];

export const authContract = {
  register: oc
    .errors({
      ...badRequestWithReason,
      ...forbiddenWithReason,
      ...conflictWithReason,
      ...tooManyRequestsWithRetry,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/auth/register",
      spec: callerAccess("none"),
      successStatus: 201,
      summary: "Create an account",
      description: [
        "For clients that are not the website: creates the account and signs it in. No credentials are needed to call it.",
        "",
        "The welcome grant is **not** credited here. It is credited, together with the email-confirmation bonus, when the email is verified (`POST /auth/email-verification/send`, then `/verify`); the amounts are in `GET /config`.",
        "",
        "If a call failed and the next one answers 409 `email_taken`, the first one did create the account: sign in with `POST /auth/login`.",
        "",
        "403 `signup_disabled` when registration is switched off. 409 `email_taken`. 400 `weak_password` or `disposable_email` (throwaway mailboxes are refused). 429 when too many accounts were created from this address; 503 when that limit cannot be checked.",
        "",
        "An invitation code can be given here only (`referralCode`, shown when `features.referralCodes` of `GET /config` is true). 400 `referral_code_invalid` when it does not invite: no account is created, so the person can correct the code or leave the field out and send the request again. The code is checked before the email is looked up, so with such a code a taken email gets this answer too; with a good code it is 409 `email_taken`.",
      ].join("\n"),
      tags: AUTH_TAGS,
    })
    .input(registerInputSchema)
    .output(registerOutputSchema),

  login: oc
    .errors({
      ...unauthorizedWithReason,
      ...tooManyRequestsError,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/auth/login",
      spec: callerAccess("none"),
      summary: "Sign in with email and password",
      description: [
        "For clients that are not the website: opens a session and answers with an access token and a refresh token. No credentials are needed to call it.",
        "",
        "401 `invalid_credentials` for a wrong password and for an unknown email alike. 429 when there were too many attempts for this account or from this address; 503 when that limit cannot be checked, in which case retry after a moment.",
      ].join("\n"),
      tags: AUTH_TAGS,
    })
    .input(loginInputSchema)
    .output(loginOutputSchema),

  refresh: oc
    .errors(unauthorizedWithReason)
    .route({
      method: "POST",
      path: "/auth/refresh",
      spec: callerAccess("none"),
      summary: "Trade a refresh token for a new pair",
      description: [
        "The refresh token in the body is the credential; no `Authorization` header is needed. It works once: the answer carries the next refresh token.",
        "",
        "Make one refresh at a time and share its result. A second request with the same token within 30 seconds still gets a pair (the answer to the first may have been lost), at most twice. Later than that the token counts as copied, the session is revoked and the user has to sign in again.",
        "",
        "401 reasons: `refresh_invalid` (not a refresh token of ours, or retried too often), `refresh_expired` (unused for 60 days, or the session is 180 days old), `session_revoked` (logout, password change), `refresh_reused` (see above).",
      ].join("\n"),
      tags: AUTH_TAGS,
    })
    .input(refreshInputSchema)
    .output(refreshOutputSchema),

  logout: oc.errors(unauthorizedWithReason).route({
    method: "POST",
    path: "/auth/logout",
    spec: callerAccess("required"),
    successStatus: 204,
    summary: "End the session of this access token",
    description:
      "Needs an access token (401 `bearer_required` for a browser session: the website signs out through its own sign-out). The access token and the session's refresh tokens stop working at once. Safe to repeat.",
    tags: AUTH_TAGS,
  }),

  logoutAll: oc.errors({ ...unauthorizedWithReason, ...forbiddenError }).route({
    method: "POST",
    path: "/auth/logout-all",
    spec: callerAccess("required"),
    successStatus: 204,
    summary: "Sign out everywhere",
    description:
      "Ends every session of the account: every app and every browser, the caller's own included. Needs an access token or a browser session.",
    tags: AUTH_TAGS,
  }),

  external: externalSignInContract,
  sessions: authSessionsContract,
  emailVerification: emailVerificationContract,
  password: passwordContract,
};
