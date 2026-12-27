import { notFound, redirect } from "next/navigation";
import type { PageSearchParams } from "@/app/account/_lib/build-account-address";
import { checkApiKeysFlag } from "@/app/account/_lib/check-api-keys-flag";
import { redirectToAccount } from "@/app/account/_lib/redirect-to-account";
import { loadDocsPageData } from "@/app/account/api-keys/docs/_lib/load-docs-page-data";
import { AnswerErrorsCard } from "@/components/api-docs/answer-errors-card";
import { CursorCard } from "@/components/api-docs/cursor-card";
import styles from "@/components/api-docs/docs.module.css";
import { ErrorsCard } from "@/components/api-docs/errors-card";
import { GenericCard } from "@/components/api-docs/generic-card";
import { LimitsCard } from "@/components/api-docs/limits-card";
import { ModelsCard } from "@/components/api-docs/models-card";
import { PromptCacheCard } from "@/components/api-docs/prompt-cache-card";
import dash from "@/components/billing/dashboard.module.css";
import { FALLBACK_MODEL_ID } from "@/lib/api-docs/code-snippets";
import { deriveCursorBaseUrl } from "@/lib/api-docs/cursor-base-url";
import { PROVIDER_ORDER } from "@/lib/api-docs/provider-order";
import {
  MAX_REQUEST_BODY_MEGABYTES,
  PUBLIC_API_ACCOUNT_LIMIT,
  PUBLIC_API_KEY_LIMIT,
} from "@/lib/api-docs/public-api-limits";
import {
  API_TURN_SLOT_LIMIT,
  DEFAULT_CURRENCY_CODE,
} from "@/lib/billing/constants";
import { formatCurrency } from "@/lib/billing/money";
import { auth } from "@/server/modules/auth/next-auth";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { ApiKeysTopNav } from "../_components/api-keys-top-nav";
import { DocsHeader } from "./_components/docs-header";

export default async function ApiKeysDocsPage({
  searchParams,
}: {
  searchParams: Promise<PageSearchParams>;
}) {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  await redirectToAccount("/account/api-keys/docs", searchParams);

  // Off for this visitor: the page does not exist.
  if (!(await checkApiKeysFlag())) {
    notFound();
  }

  const { keys, balance, models, priceMinorUnits } = await loadDocsPageData();

  // The API itself says the feature is closed for this account.
  if (keys.access.state === "disabled") {
    notFound();
  }

  const currencyCode = balance?.total.currencyCode ?? DEFAULT_CURRENCY_CODE;
  const balanceText = balance
    ? formatCurrency(
        balance.total.amountMinor,
        currencyCode,
        await getMinorUnits(currencyCode)
      )
    : null;
  const sampleModelId = models?.[0]?.id ?? FALLBACK_MODEL_ID;

  return (
    <>
      <ApiKeysTopNav balanceText={balanceText} current="docs" />
      <main className={dash.body}>
        <DocsHeader />
        <div className={styles.layout}>
          <div className={styles.column}>
            <CursorCard cursorBaseUrl={deriveCursorBaseUrl(keys.baseUrl)} />
            <GenericCard baseUrl={keys.baseUrl} sampleModelId={sampleModelId} />
          </div>
          <div className={styles.column}>
            <ModelsCard
              minorUnits={priceMinorUnits}
              models={models}
              providerOrder={PROVIDER_ORDER}
            />
            <LimitsCard
              bodyMegabytes={MAX_REQUEST_BODY_MEGABYTES}
              maxKeys={keys.limits.maxKeys}
              parallelRequests={API_TURN_SLOT_LIMIT}
              perAccountPerMinute={PUBLIC_API_ACCOUNT_LIMIT}
              perKeyPerMinute={PUBLIC_API_KEY_LIMIT}
            />
          </div>
        </div>
        <PromptCacheCard />
        <AnswerErrorsCard />
        <ErrorsCard />
      </main>
    </>
  );
}
