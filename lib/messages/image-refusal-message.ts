import type { ImageRefusalReason } from "@/lib/ai/tools/generate-image";
import { MAX_GENERATED_IMAGES_PER_TURN } from "@/lib/billing/constants";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import type { TranslateFn } from "@/lib/i18n/format";

/**
 * The image card's text for a refused `generateImage` call, or undefined when
 * the call was not refused. `translate` is scoped to `chat.media`.
 */
export const getImageRefusalMessage = (
  refusalReason: ImageRefusalReason | undefined,
  translate: TranslateFn,
  isEmailBonusOffered?: boolean
): string | undefined => {
  switch (refusalReason) {
    case "limit":
      return translate("imageRefusedLimit", {
        limit: MAX_GENERATED_IMAGES_PER_TURN,
      });
    case "balance":
      return isEmailBonusOffered
        ? translate("imageRefusedBalanceEmailBonus", {
            amount: formatEmailBonusAmount(),
          })
        : translate("imageRefusedBalance");
    default:
      return;
  }
};
