import { notFound, redirect } from "next/navigation";
import type { PageSearchParams } from "@/app/account/_lib/build-account-address";
import { checkApiKeysFlag } from "@/app/account/_lib/check-api-keys-flag";
import { redirectToAccount } from "@/app/account/_lib/redirect-to-account";
import { loadApiKeysPageData } from "@/app/account/api-keys/_lib/load-api-keys-page-data";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { formatCurrency } from "@/lib/billing/money";
import { auth } from "@/server/modules/auth/next-auth";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { ApiKeysTopNav } from "./_components/api-keys-top-nav";
import { ApiKeysView } from "./_components/api-keys-view";

export default async function ApiKeysPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  await redirectToAccount("/account/api-keys", searchParams);

  // Off for this visitor: the page does not exist.
  if (!(await checkApiKeysFlag())) {
    notFound();
  }

  const { apiKeys, balance, canTopUp } = await loadApiKeysPageData();

  // The API itself says the feature is closed for this account.
  if (apiKeys.access.state === "disabled") {
    notFound();
  }

  const currencyCode = balance?.total.currencyCode ?? DEFAULT_CURRENCY_CODE;
  const minorUnits = await getMinorUnits(currencyCode);
  const balanceText = balance
    ? formatCurrency(balance.total.amountMinor, currencyCode, minorUnits)
    : null;

  return (
    <>
      <ApiKeysTopNav balanceText={balanceText} />
      <ApiKeysView
        balanceTotal={balance?.total ?? null}
        canTopUp={canTopUp}
        currencyCode={currencyCode}
        email={session.user.email ?? null}
        initialData={apiKeys}
        minorUnits={minorUnits}
        renderedAt={new Date().toISOString()}
      />
    </>
  );
}
