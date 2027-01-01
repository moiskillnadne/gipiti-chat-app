import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { serviceUnavailableError } from "@/server/api/_kit/common-errors";
import {
  externalExchangeInputSchema,
  loginOutputSchema,
} from "@/server/api/v1/_schemas/auth";
import {
  tooManyRequestsWithRetry,
  unauthorizedWithReason,
} from "@/server/api/v1/_schemas/auth-errors";

export const externalSignInContract = {
  exchange: oc
    .errors({
      ...unauthorizedWithReason,
      ...tooManyRequestsWithRetry,
      ...serviceUnavailableError,
    })
    .route({
      method: "POST",
      path: "/auth/external/exchange",
      spec: callerAccess("none"),
      summary: "Finish a sign-in with Yandex ID or VK ID",
      description: [
        "The app opens the phone's browser at `/api/sign-in/{yandex|vk}/start?purpose=app&app_redirect=...&app_challenge=...&platform=ios|android`, where `app_redirect` is `https://gipiti.ru/app/sign-in` for Android and `gipiti://sign-in` for iOS (no other value is taken) and `app_challenge` is the PKCE S256 challenge (43 base64url characters) of a verifier it keeps. The app is handed `<app_redirect>?code=...`, or `?error=cancelled|unavailable|expired|rate_limited`; for Android through an `intent://` link to its package, so that no request goes to that address.",
        "",
        "Exchanges that code with the verifier for the same answer as `POST /auth/login`. The code lives 2 minutes and one try spends it. Every bad code is 401 `invalid_code`: start again. No credentials are needed to call it.",
      ].join("\n"),
      tags: ["auth"],
    })
    .input(externalExchangeInputSchema)
    .output(loginOutputSchema),
};
