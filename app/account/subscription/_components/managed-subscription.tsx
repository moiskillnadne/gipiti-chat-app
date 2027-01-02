import { BadgePercent, CreditCard, Gem, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { buildManageDialogData } from "@/app/account/subscription/_lib/build-manage-dialog-data";
import type { BalanceDto, SubscriptionDto } from "@/client/shared/api/types";
import { getTranslations } from "@/lib/i18n/translate";
import { PastDueBlock } from "../../_components/past-due-block";
import { SettingsGroup } from "../../_components/settings-group";
import { SettingsRow } from "../../_components/settings-row";
import { buildPastDue } from "../../_lib/build-past-due";
import { formatExactMoney } from "../../_lib/format-exact-money";
import {
  buildSubscriptionView,
  type ManagedState,
} from "../_lib/build-subscription-view";
import { CancelRow } from "./cancel-row";
import { ResumeAction } from "./resume-action";

/** A subscription that has something to manage, with the payments inside. */
export async function ManagedSubscription({
  subscription,
  state,
  balance,
  currencyCode,
  minorUnits,
  payments,
}: {
  subscription: SubscriptionDto;
  state: ManagedState;
  balance: BalanceDto | null;
  currencyCode: string;
  minorUnits: number;
  payments: ReactNode;
}) {
  const t = await getTranslations("account.subscription");
  const tAccount = await getTranslations("account");
  const tManage = await getTranslations("auth.subscription.manage");
  const now = new Date();
  const view = buildSubscriptionView({
    subscription,
    state,
    balance,
    currencyCode,
    minorUnits,
    now,
    t,
    tManage,
  });
  const format = (amountMinor: number): string =>
    formatExactMoney(amountMinor, currencyCode, minorUnits);
  const { cancelData, resumeData } = buildManageDialogData({
    subscription,
    balance,
    priceText: subscription.price
      ? format(subscription.price.amountMinor)
      : "—",
    formatAmount: format,
    minorUnits,
    now,
    t: await getTranslations("account.subscription.discount"),
  });

  return (
    <>
      {state === "past_due" && (
        <PastDueBlock
          {...buildPastDue({
            subscription,
            minorUnits,
            now,
            t: tAccount,
          })}
          actionLabel={tAccount("pastDue.action")}
          label={tAccount("pastDue.label")}
        />
      )}
      {view.headline && (
        <section className="flex flex-col gap-1.5 px-1">
          <h2 className="font-light text-[26px] leading-tight tracking-[-0.02em]">
            {view.headline.title}
          </h2>
          <p className="text-[15px] text-ink-3 leading-normal">
            {view.headline.body}
          </p>
        </section>
      )}
      {view.action === "resume" && (
        <ResumeAction data={resumeData} note={view.note} />
      )}
      <SettingsGroup>
        <SettingsRow
          description={view.plan.description}
          icon={<Gem />}
          label={t("plan")}
          value={view.plan.name}
        />
        {view.discount && (
          <SettingsRow
            description={view.discount.description ?? undefined}
            icon={<BadgePercent />}
            label={view.discount.label}
            value={view.discount.value}
          />
        )}
        <SettingsRow
          icon={<CreditCard />}
          label={t("card")}
          value={view.cardText}
        />
        <SettingsRow
          description={view.pool.description ?? undefined}
          icon={<Wallet />}
          label={t("pool")}
          value={view.pool.amountText}
        />
      </SettingsGroup>
      {payments}
      {view.action === "cancel" && (
        <CancelRow data={cancelData} note={view.note} />
      )}
    </>
  );
}
