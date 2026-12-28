import { TopUpButton } from "@/app/account/_components/top-up-button";
import { minorToMajorUnits } from "@/lib/billing/money";
import { getTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import type { BalanceViewState } from "@/server/modules/subscription/subscription-state";
import type { BalanceView } from "../_lib/build-balance-view";
import type { AccountHomeData } from "../_lib/load-account-home";
import { HomeNotice } from "./home-notice";
import { MoneyFigure } from "./money-figure";
import { PoolBar } from "./pool-bar";

const BUTTON_CLASS =
  "flex h-12 w-full items-center justify-center gap-2 rounded-[12px] border font-medium text-[15px] motion-safe:transition-colors [&_svg]:size-4";
const PRIMARY_CLASS = "border-ink bg-ink text-paper hover:bg-ink-2";
const OUTLINE_CLASS = "border-rule-strong bg-card text-ink hover:border-ink";

/** The balance, its two pools and the one top-up button of the account. */
export async function BalanceSection({
  view,
  state,
  isLow,
  data,
}: {
  view: BalanceView;
  state: BalanceViewState;
  isLow: boolean;
  data: Pick<
    AccountHomeData,
    | "topup"
    | "topupMinorUnits"
    | "hasAlternativePaymentMethods"
    | "hasFirstPaymentBonus"
  >;
}) {
  const t = await getTranslations("account");
  const tLow = await getTranslations("auth.subscription.balance.banner.low");
  const {
    topup,
    topupMinorUnits,
    hasAlternativePaymentMethods,
    hasFirstPaymentBonus,
  } = data;

  return (
    <section className="flex flex-col gap-5 px-1">
      <div className="flex flex-col gap-2.5">
        <h2 className="text-ink-3 text-sm">{t("balanceLabel")}</h2>
        <MoneyFigure {...view.figure} />
        {view.notes.map((note) => (
          <p className="text-ink-2 text-sm leading-[1.45]" key={note}>
            {note}
          </p>
        ))}
      </div>
      {isLow && (
        <HomeNotice
          // Without the button there is nothing to tell the user to do.
          body={topup ? tLow("body") : undefined}
          title={tLow("title")}
          tone="warn"
        />
      )}
      <PoolBar hasBar={view.hasBar} pools={view.pools} />
      {topup && (
        <TopUpButton
          className={cn(
            BUTTON_CLASS,
            state === "past_due" ? OUTLINE_CLASS : PRIMARY_CLASS
          )}
          hasAlternativePaymentMethods={hasAlternativePaymentMethods}
          hasFirstPaymentBonus={hasFirstPaymentBonus}
          label={t("topUp")}
          minAmountMajor={minorToMajorUnits(
            topup.min.amountMinor,
            topupMinorUnits
          )}
          minorUnits={topupMinorUnits}
        />
      )}
    </section>
  );
}
