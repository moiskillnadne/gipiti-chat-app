import { TriangleAlert } from "lucide-react";
import type { CreateBlock } from "@/app/account/api-keys/_lib/key-view";
import {
  MANAGE_SUBSCRIPTION_PATH,
  VERIFY_EMAIL_PATH,
} from "@/app/account/api-keys/_lib/paths";
import { useTranslations } from "@/lib/i18n/translate";
import { ActionLink, TopUpAction } from "../../_components/access-links";

export const CREATE_NOTE_ID = "account-api-keys-create-note";

const NOTE_KEY_BY_BLOCK = {
  limit: "limitReached",
  no_balance: "noBalanceNote",
  purchase_required: "purchaseNote",
  email_not_verified: "emailNote",
  unavailable: "unavailableNote",
} as const satisfies Record<Exclude<CreateBlock, "none">, string>;

/** Why no new key can be made, for an account that already holds keys. */
export function CreateNote({
  block,
  maxKeys,
  paidText,
  requiredText,
  canTopUp,
}: {
  block: Exclude<CreateBlock, "none">;
  maxKeys: number;
  paidText: string;
  requiredText: string;
  canTopUp: boolean;
}) {
  const t = useTranslations("apiKeys.header");
  const tGate = useTranslations("apiKeys.gate");
  const needsMoney = block === "purchase_required" || block === "no_balance";

  return (
    <div className="flex gap-3 rounded-[16px] bg-warn-soft p-4">
      <TriangleAlert aria-hidden className="size-5 shrink-0 text-warn-ink" />
      <div className="flex min-w-0 flex-col items-start gap-2">
        <p className="text-sm leading-[1.45]" id={CREATE_NOTE_ID}>
          {t(NOTE_KEY_BY_BLOCK[block], {
            limit: maxKeys,
            paid: paidText,
            required: requiredText,
          })}
        </p>
        {needsMoney && canTopUp && <TopUpAction label={t("topUpLink")} />}
        {block === "purchase_required" && (
          <ActionLink
            href={MANAGE_SUBSCRIPTION_PATH}
            label={t("subscribeLink")}
          />
        )}
        {block === "email_not_verified" && (
          <ActionLink href={VERIFY_EMAIL_PATH} label={tGate("emailAction")} />
        )}
      </div>
    </div>
  );
}
