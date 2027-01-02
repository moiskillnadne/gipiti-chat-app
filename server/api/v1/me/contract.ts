import { oc } from "@orpc/contract";

import { callerAccess } from "@/server/api/_kit/caller-access";
import { unauthorizedError } from "@/server/api/_kit/common-errors";
import { meSchema } from "@/server/api/v1/_schemas/me";
import { meApiKeysContract } from "@/server/api/v1/me/api-keys/contract";
import { meBillingContract } from "@/server/api/v1/me/billing/contract";
import { meDeletionContract } from "@/server/api/v1/me/deletion/contract";
import { meEmailPreferencesContract } from "@/server/api/v1/me/email-preferences/contract";
import { meFavoritePromptsContract } from "@/server/api/v1/me/favorite-prompts/contract";
import { meIntegrationsContract } from "@/server/api/v1/me/integrations/contract";
import { mePaywallContract } from "@/server/api/v1/me/paywall/contract";
import { meQuizzesContract } from "@/server/api/v1/me/quizzes/contract";
import { meReferralContract } from "@/server/api/v1/me/referral/contract";
import { meSignInMethodsContract } from "@/server/api/v1/me/sign-in-methods/contract";
import { meSubscriptionContract } from "@/server/api/v1/me/subscription/contract";

export const meContract = {
  get: oc
    .errors(unauthorizedError)
    .route({
      method: "GET",
      path: "/me",
      spec: callerAccess("required"),
      summary: "The signed-in user and their balance",
      tags: ["me"],
    })
    .output(meSchema),

  favoritePrompts: meFavoritePromptsContract,
  quizzes: meQuizzesContract,
  billing: meBillingContract,
  subscription: meSubscriptionContract,
  apiKeys: meApiKeysContract,
  integrations: meIntegrationsContract,
  referral: meReferralContract,
  paywall: mePaywallContract,
  emailPreferences: meEmailPreferencesContract,
  signInMethods: meSignInMethodsContract,
  deletion: meDeletionContract,
};
