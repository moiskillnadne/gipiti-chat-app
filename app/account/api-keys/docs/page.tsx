import { notFound } from "next/navigation";

import { checkApiKeysFlag } from "@/app/account/_lib/check-api-keys-flag";
import { loadDocsPageData } from "@/app/account/api-keys/docs/_lib/load-docs-page-data";
import { AnswerErrorsCard } from "@/components/api-docs/answer-errors-card";
import { CursorCard } from "@/components/api-docs/cursor-card";
import { ErrorsCard } from "@/components/api-docs/errors-card";
import { GenericCard } from "@/components/api-docs/generic-card";
import { LimitsCard } from "@/components/api-docs/limits-card";
import { ModelsCard } from "@/components/api-docs/models-card";
import { PromptCacheCard } from "@/components/api-docs/prompt-cache-card";
import { FALLBACK_MODEL_ID } from "@/lib/api-docs/code-snippets";
import { deriveCursorBaseUrl } from "@/lib/api-docs/cursor-base-url";
import { PROVIDER_ORDER } from "@/lib/api-docs/provider-order";
import {
  MAX_REQUEST_BODY_MEGABYTES,
  PUBLIC_API_ACCOUNT_LIMIT,
  PUBLIC_API_KEY_LIMIT,
} from "@/lib/api-docs/public-api-limits";
import { API_TURN_SLOT_LIMIT } from "@/lib/billing/constants";
import { getTranslations } from "@/lib/i18n/server-translate";
import { SectionHeader } from "../../_components/section-header";
import { requireAccountAccess } from "../../_lib/require-account-access";

export default async function AccountApiKeysDocsPage() {
  await requireAccountAccess();

  // Off for this visitor: the page does not exist.
  if (!(await checkApiKeysFlag())) {
    notFound();
  }

  const { keys, models, priceMinorUnits } = await loadDocsPageData();

  // The API itself says the feature is closed for this account.
  if (keys.access.state === "disabled") {
    notFound();
  }

  const t = await getTranslations("account.apiKeys");
  const tHeader = await getTranslations("apiKeys.docs.header");
  const sampleModelId = models?.[0]?.id ?? FALLBACK_MODEL_ID;

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        back={{
          href: "/account/api-keys",
          label: t("docsBack"),
          parent: t("title"),
        }}
        title={t("docsTitle")}
      />
      <p className="text-ink-2 text-sm leading-[1.5]">{tHeader("lede")}</p>
      {/* The cards space themselves on the old page; here the column does.
          The error table keeps its columns readable and scrolls on a phone. */}
      <div className="flex min-w-0 flex-col gap-4 [&>section]:m-0! [&_[aria-labelledby=docs-errors-title]_table]:min-w-[560px]">
        <CursorCard cursorBaseUrl={deriveCursorBaseUrl(keys.baseUrl)} />
        <GenericCard baseUrl={keys.baseUrl} sampleModelId={sampleModelId} />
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
        <PromptCacheCard />
        <AnswerErrorsCard />
        <ErrorsCard />
      </div>
    </div>
  );
}
