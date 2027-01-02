import { requireAuth } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { meApiKeysRouter } from "@/server/api/v1/me/api-keys/router";
import { meBillingRouter } from "@/server/api/v1/me/billing/router";
import { meDeletionRouter } from "@/server/api/v1/me/deletion/router";
import { meEmailPreferencesRouter } from "@/server/api/v1/me/email-preferences/router";
import { meFavoritePromptsRouter } from "@/server/api/v1/me/favorite-prompts/router";
import { meIntegrationsRouter } from "@/server/api/v1/me/integrations/router";
import { loadMe } from "@/server/api/v1/me/load-me";
import { mePaywallRouter } from "@/server/api/v1/me/paywall/router";
import { meQuizzesRouter } from "@/server/api/v1/me/quizzes/router";
import { meReferralRouter } from "@/server/api/v1/me/referral/router";
import { meSignInMethodsRouter } from "@/server/api/v1/me/sign-in-methods/router";
import { meSubscriptionRouter } from "@/server/api/v1/me/subscription/router";

export const meRouter = {
  get: v1.me.get.use(requireAuth).handler(async ({ context, errors }) => {
    const me = await loadMe(context.principal.userId);

    // The account behind the session is gone.
    if (!me) {
      throw errors.UNAUTHORIZED();
    }

    return me;
  }),

  favoritePrompts: meFavoritePromptsRouter,
  quizzes: meQuizzesRouter,
  billing: meBillingRouter,
  subscription: meSubscriptionRouter,
  apiKeys: meApiKeysRouter,
  integrations: meIntegrationsRouter,
  referral: meReferralRouter,
  paywall: mePaywallRouter,
  emailPreferences: meEmailPreferencesRouter,
  signInMethods: meSignInMethodsRouter,
  deletion: meDeletionRouter,
};
