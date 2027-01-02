import { requireAuth } from "@/server/api/_kit/middleware";
import { toPaywallDto } from "@/server/api/v1/_mappers/paywall";
import { v1 } from "@/server/api/v1/implementer";
import { loadPaywall } from "@/server/modules/paywall/load-paywall";

export const mePaywallRouter = {
  get: v1.me.paywall.get
    .use(requireAuth)
    .handler(async ({ context, errors }) => {
      const paywall = await loadPaywall(context.principal.userId);
      // The account behind the session is gone.
      if (!paywall) {
        throw errors.UNAUTHORIZED();
      }

      return toPaywallDto(paywall);
    }),
};
