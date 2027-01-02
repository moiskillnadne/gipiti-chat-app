import type { EmailKind } from "@/server/db/schema";
import { emailConfig } from "@/server/integrations/resend/client";
import type { RenderedEmail } from "@/server/modules/email/layout/render-email";
import { getLowBalanceEmail } from "@/server/modules/email/lifecycle/low-balance";
import { getModelsEmail } from "@/server/modules/email/lifecycle/models";
import { getSavingEmail } from "@/server/modules/email/lifecycle/saving";
import { getWelcomeEmail } from "@/server/modules/email/lifecycle/welcome";
import { getWinBackEmail } from "@/server/modules/email/lifecycle/win-back";
import type { SendLifecycleEmailParams } from "@/server/modules/email/send-lifecycle-email";
import {
  oneClickUrl,
  subscribeUrl,
  unsubscribeUrl,
} from "@/server/modules/email-preferences/links";
import type { AccountFacts } from "@/server/modules/lifecycle-emails/queries/facts";

const TRAILING_SLASHES = /\/+$/;

type LetterInput = {
  kind: EmailKind;
  facts: AccountFacts;
  now: Date;
  isAppPageShown: boolean;
};

const renderTip = (
  { kind, facts, now, isAppPageShown }: LetterInput,
  appUrl: string
): RenderedEmail => {
  const { userId, consentedAt, balance, lastWroteAt } = facts;
  if (!consentedAt) {
    throw new Error("A tip needs a consent in force");
  }
  const context = {
    appUrl,
    unsubscribeUrl: unsubscribeUrl(userId),
    consentDate: consentedAt,
  };
  if (kind === "models") {
    return getModelsEmail(context);
  }
  if (kind === "saving") {
    return getSavingEmail(context);
  }
  if (kind === "low_balance" && balance) {
    return getLowBalanceEmail({
      ...context,
      balanceMinor: balance.totalMinor,
      now,
    });
  }
  if (kind === "win_back" && lastWroteAt) {
    return getWinBackEmail({
      ...context,
      lastMessageAt: lastWroteAt,
      isAppPageShown,
    });
  }
  throw new Error(`Nothing to write the letter ${kind} from`);
};

/** The call's parameters for a letter that is due. */
export const renderLetter = (
  input: LetterInput & { idempotencyKey: string }
): SendLifecycleEmailParams => {
  const { kind, facts, idempotencyKey } = input;
  const appUrl = emailConfig.appUrl.replace(TRAILING_SLASHES, "");
  const envelope = { to: facts.email, idempotencyKey };

  if (kind === "welcome") {
    return {
      ...envelope,
      kind,
      email: getWelcomeEmail({
        appUrl,
        subscribeUrl: subscribeUrl(facts.userId),
        isSubscribed: facts.consentedAt !== null,
      }),
    };
  }

  return {
    ...envelope,
    kind,
    email: renderTip(input, appUrl),
    oneClickUnsubscribeUrl: oneClickUrl(facts.userId),
  };
};
