import {
  EMAIL_BONUS_OFFER_CAUSE,
  formatEmailBonusAmount,
} from "@/lib/billing/email-bonus-offer";
import { ChatSDKError } from "@/lib/errors";
import { getTranslations } from "@/lib/i18n/translate";
import { generateUUID } from "@/lib/utils";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";
import { saveMessages } from "@/server/modules/chat/queries/save-messages";
import type { ChatTurnContext } from "./context";

/**
 * Pre-inference balance gate. When the balance is below the minimum for the
 * turn's mode (`ctx.balanceCheck`), persist a localized assistant notice (so
 * the chat isn't left empty) and return a quota_exceeded Response for the
 * caller to send. Returns null to proceed. An account that can still get the
 * email bonus is offered it: in the notice, and by the response's `cause`.
 *
 * Runs after prepareChatTurn so the user message is already saved.
 */
export async function enforceBalance(
  ctx: ChatTurnContext
): Promise<Response | null> {
  if (ctx.balanceCheck.isSufficient) {
    return null;
  }

  const t = await getTranslations("chat");
  const isEmailBonusOffered = await canGetEmailBonus(ctx.userId);
  const notice = isEmailBonusOffered
    ? t("errors.quotaExceededEmailBonusAssistant", {
        amount: formatEmailBonusAmount(),
      })
    : t("errors.quotaExceededAssistant");
  await saveMessages({
    messages: [
      {
        chatId: ctx.chatId,
        id: generateUUID(),
        role: "assistant",
        parts: [{ type: "text", text: notice }],
        attachments: [],
        createdAt: new Date(),
        modelId: null,
      },
    ],
  });

  return new ChatSDKError(
    "quota_exceeded:chat",
    isEmailBonusOffered ? EMAIL_BONUS_OFFER_CAUSE : undefined,
    "Insufficient balance. Please top up to continue."
  ).toResponse();
}
