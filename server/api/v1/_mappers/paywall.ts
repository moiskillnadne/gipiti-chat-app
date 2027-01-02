import { toTopupBoundsDto } from "@/server/api/v1/_mappers/me";
import type { PaywallOutput } from "@/server/api/v1/_schemas/paywall";
import type { Paywall } from "@/server/modules/paywall/load-paywall";

export const toPaywallDto = (paywall: Paywall): PaywallOutput => ({
  isEligible: paywall.isEligible,
  isPreviewAllowed: paywall.isPreviewAllowed,
  isEmailBonusOffered: paywall.isEmailBonusOffered,
  hasFirstPaymentBonus: paywall.hasFirstPaymentBonus,
  hasAlternativePaymentMethods: paywall.hasAlternativePaymentMethods,
  hasSubscriptionAlternativePaymentMethods:
    paywall.hasSubscriptionAlternativePaymentMethods,
  topup: toTopupBoundsDto(paywall.topupBounds),
});
