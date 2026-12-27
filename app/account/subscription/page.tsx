import { loadManagePageData } from "@/app/account/subscription/_lib/load-manage-page-data";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getTranslations } from "@/lib/i18n/translate";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { SectionHeader } from "../_components/section-header";
import { requireAccountAccess } from "../_lib/require-account-access";
import { ManagedSubscription } from "./_components/managed-subscription";
import { OfferBlock } from "./_components/offer-block";
import { PaymentsList } from "./_components/payments-list";
import { isManagedState } from "./_lib/build-subscription-view";

export default async function AccountSubscriptionPage() {
  await requireAccountAccess();

  const { subscription, balance, payments, paymentsNextCursor } =
    await loadManagePageData();
  const currencyCode =
    balance?.total.currencyCode ??
    subscription?.price?.currencyCode ??
    DEFAULT_CURRENCY_CODE;
  const minorUnits = await getMinorUnits(currencyCode);
  const t = await getTranslations("account.subscription");

  const paymentsList = (
    <PaymentsList
      initialCursor={paymentsNextCursor}
      initialPayments={payments}
      // A new payment starts the list over, so no row falls between pages.
      key={payments[0]?.id ?? "none"}
      minorUnits={minorUnits}
    />
  );

  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title={t("title")} />
      {subscription && isManagedState(subscription.state) ? (
        <ManagedSubscription
          balance={balance}
          currencyCode={currencyCode}
          minorUnits={minorUnits}
          payments={paymentsList}
          state={subscription.state}
          subscription={subscription}
        />
      ) : (
        <>
          <OfferBlock currencyCode={currencyCode} />
          {paymentsList}
        </>
      )}
    </div>
  );
}
