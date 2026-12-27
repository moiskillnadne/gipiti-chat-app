import { notFound } from "next/navigation";

import { checkApiKeysFlag } from "@/app/account/_lib/check-api-keys-flag";
import { loadApiKeysPageData } from "@/app/account/api-keys/_lib/load-api-keys-page-data";
import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { requireAccountAccess } from "../_lib/require-account-access";
import { AccountKeysView } from "./_components/account-keys-view";

export default async function AccountApiKeysPage() {
  const { user } = await requireAccountAccess();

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

  return (
    <AccountKeysView
      balance={balance?.total ?? null}
      canTopUp={canTopUp}
      currencyCode={currencyCode}
      email={user.email ?? null}
      initialData={apiKeys}
      minorUnits={await getMinorUnits(currencyCode)}
      renderedAt={new Date().toISOString()}
    />
  );
}
