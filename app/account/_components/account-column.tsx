import { resolveBalanceViewState } from "@/app/account/_lib/balance-view-state";
import { getTranslations } from "@/lib/i18n/translate";
import { buildAccountSectionGroups } from "../_lib/account-sections";
import { buildBalanceView } from "../_lib/build-balance-view";
import { buildBonusRows } from "../_lib/build-bonus-rows";
import { buildCancelledNotice } from "../_lib/build-cancelled-notice";
import { buildPastDue } from "../_lib/build-past-due";
import { resolveHomeNotices } from "../_lib/home-notices";
import { loadAccountHome } from "../_lib/load-account-home";
import { requireAccountAccess } from "../_lib/require-account-access";
import { BalanceSection } from "./balance-section";
import { BonusSection } from "./bonus-section";
import { HideOnSection } from "./hide-on-section";
import { HomeNotice } from "./home-notice";
import { PastDueBlock } from "./past-due-block";
import { RevalidateOnBalanceChange } from "./revalidate-on-balance-change";
import { SectionNav } from "./section-nav";
import { WithheldNotice } from "./withheld-notice";

const SUBSCRIPTION_HREF = "/account/subscription";

/** The balance, the notices and the list of sections. */
export async function AccountColumn() {
  const { user } = await requireAccountAccess();
  const data = await loadAccountHome(user.id);
  const { balance, subscription, currencyCode, minorUnits } = data;
  const t = await getTranslations("account");
  const tBalance = await getTranslations("auth.subscription.balance");
  const tCancelled = await getTranslations(
    "auth.subscription.balance.banner.cancelled"
  );

  const totalMinor = balance?.total.amountMinor ?? 0;
  const state = resolveBalanceViewState(subscription, totalMinor);
  const periodEnd = subscription
    ? new Date(subscription.currentPeriodEnd)
    : null;
  const now = new Date();
  const notices = resolveHomeNotices({
    state,
    totalMinor,
    isSignupBonusWithheld: data.isSignupBonusWithheld,
    isEmailVerified: user.emailVerified,
    hasEmail: Boolean(user.email),
    isQuizCompleted: data.isQuizCompleted,
  });
  const view = buildBalanceView({
    balance,
    currencyCode,
    minorUnits,
    state,
    periodEnd,
    now,
    t,
    tBalance,
  });
  const pastDue =
    notices.isPastDue && subscription
      ? buildPastDue({ subscription, minorUnits, now, t })
      : null;
  const tDiscount = await getTranslations("account.subscription.discount");
  const cancelled =
    notices.isCancelled && periodEnd
      ? buildCancelledNotice({
          periodEnd,
          subscriptionMinor: balance?.subscription.amountMinor ?? 0,
          topupMinor: balance?.topup.amountMinor ?? 0,
          currencyCode,
          minorUnits,
          tCancelled,
          discount: subscription?.discount ?? null,
          tDiscount,
        })
      : null;
  const bonusRows = buildBonusRows({ notices, currencyCode, minorUnits, t });
  const groups = buildAccountSectionGroups({
    subscription,
    apiKeys: data.apiKeys,
    spending: data.spending,
    memory: data.memory,
    integrations: data.integrations,
    isInviteEnabled: data.isInviteEnabled,
    isAppPageOffered: data.isAppPageOffered,
    now,
    t,
  }).map((rows) =>
    rows.map(({ icon: Icon, ...row }) => ({ ...row, icon: <Icon /> }))
  );

  return (
    <div className="flex flex-col gap-5 lg:gap-6">
      <RevalidateOnBalanceChange
        balanceSignature={`${balance?.subscription.amountMinor}:${balance?.topup.amountMinor}`}
      />
      <HideOnSection segment="subscription">
        {pastDue && (
          <PastDueBlock
            {...pastDue}
            actionLabel={t("pastDue.action")}
            label={t("pastDue.label")}
          />
        )}
        {cancelled && (
          <HomeNotice
            {...cancelled}
            action={{ href: SUBSCRIPTION_HREF, label: tCancelled("resume") }}
            tone="neutral"
          />
        )}
      </HideOnSection>
      <BalanceSection
        data={data}
        isLow={notices.isLow}
        state={state}
        view={view}
      />
      {notices.showsWithheldNotice && <WithheldNotice />}
      {bonusRows && <BonusSection email={user.email ?? ""} rows={bonusRows} />}
      <SectionNav groups={groups} />
    </div>
  );
}
