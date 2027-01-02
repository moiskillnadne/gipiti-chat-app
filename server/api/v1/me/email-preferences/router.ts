import { requireAuth } from "@/server/api/_kit/middleware";
import { v1 } from "@/server/api/v1/implementer";
import { readLifecycleEmailsFlag } from "@/server/http/read-lifecycle-emails-flag";
import { closeBanner } from "@/server/modules/email-preferences/close-banner";
import { loadEmailPreferences } from "@/server/modules/email-preferences/load-email-preferences";
import { setSubscription } from "@/server/modules/email-preferences/set-subscription";

export const meEmailPreferencesRouter = {
  get: v1.me.emailPreferences.get
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const preferences = await loadEmailPreferences(context.principal.userId);
      // The account behind the session is gone.
      if (!preferences) {
        throw errors.UNAUTHORIZED();
      }

      return preferences;
    }),

  update: v1.me.emailPreferences.update
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const { userId } = context.principal;
      if (input.isSubscribed && !(await readLifecycleEmailsFlag(userId))) {
        throw errors.FORBIDDEN({
          data: { reason: "email_preferences_unavailable" },
        });
      }

      const result = await setSubscription({ userId, ...input });
      if (result.kind === "refused") {
        if (result.reason === "unknown_text_version") {
          throw errors.BAD_REQUEST({ data: { reason: result.reason } });
        }
        throw errors.FORBIDDEN({ data: { reason: result.reason } });
      }

      const preferences = await loadEmailPreferences(userId);
      if (!preferences) {
        throw errors.UNAUTHORIZED();
      }

      return preferences;
    }),

  dismissBanner: v1.me.emailPreferences.dismissBanner
    .use(requireAuth)
    .handler(async ({ context }) => {
      await closeBanner(context.principal.userId);
    }),
};
