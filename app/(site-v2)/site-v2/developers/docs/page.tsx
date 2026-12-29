import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import {
  docsBreadcrumbJsonLd,
  docsMetadata,
} from "@/app/(marketing)/developers/_lib/developers-page-meta";
import { loadPublicPrices } from "@/app/(marketing)/developers/_lib/load-public-prices";
import { UnsupportedCard } from "@/app/(marketing)/developers/docs/_components/unsupported-card";
import { AnswerErrorsCard } from "@/components/api-docs/answer-errors-card";
import { CursorCard } from "@/components/api-docs/cursor-card";
import { ErrorsCard } from "@/components/api-docs/errors-card";
import { GenericCard } from "@/components/api-docs/generic-card";
import { LimitsCard } from "@/components/api-docs/limits-card";
import { ModelsCard } from "@/components/api-docs/models-card";
import { PromptCacheCard } from "@/components/api-docs/prompt-cache-card";
import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import styles from "@/components/site-v2/developers/docs.module.css";
import { DocsNav } from "@/components/site-v2/developers/docs-nav";
import { PageHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import { SitePage } from "@/components/site-v2/site-page";
import { deriveCursorBaseUrl } from "@/lib/api-docs/cursor-base-url";
import { PROVIDER_ORDER } from "@/lib/api-docs/provider-order";
import {
  MAX_REQUEST_BODY_MEGABYTES,
  PUBLIC_API_ACCOUNT_LIMIT,
  PUBLIC_API_KEY_LIMIT,
} from "@/lib/api-docs/public-api-limits";
import { API_TURN_SLOT_LIMIT, RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { getTranslations } from "@/lib/i18n/server-translate";
import {
  DEVELOPERS_PATH,
  IS_DEVELOPERS_SECTION_ENABLED,
} from "@/lib/marketing/developers-config";
import {
  API_KEYS_PAGE_PATH,
  developersDocsMetadata,
  developersMetadata,
  FEATURED_PRICE_MODEL_IDS,
} from "@/lib/marketing/developers-content";
import { pickSampleModelId } from "@/lib/marketing/developers-prices";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";
import { MAX_ACTIVE_API_KEYS } from "@/server/modules/api-keys/policy";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = docsMetadata;

export default async function SiteV2DevelopersDocsPage(): Promise<ReactElement> {
  if (!IS_DEVELOPERS_SECTION_ENABLED) {
    notFound();
  }

  const [prices, t, tHeader] = await Promise.all([
    loadPublicPrices(),
    getTranslations("developers.docs"),
    getTranslations("apiKeys.docs.header"),
  ]);
  const baseUrl = getPublicApiBaseUrl();
  const sampleModelId = pickSampleModelId(
    prices?.models ?? null,
    FEATURED_PRICE_MODEL_IDS
  );

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(docsBreadcrumbJsonLd),
        }}
        type="application/ld+json"
      />
      <SitePage>
        <Breadcrumbs
          items={[
            {
              label: developersMetadata.breadcrumbName,
              href: developersMetadata.path,
            },
            { label: developersDocsMetadata.breadcrumbName },
          ]}
        />
        <div className={shared.wrap} data-section="hero">
          <PageHeading
            isUnderBreadcrumbs
            lead={tHeader("lede")}
            title={t("title")}
          />
          <p className={styles.access}>
            {t("accessBefore")}
            <Link href={API_KEYS_PAGE_PATH} prefetch={false}>
              {t("keysLink")}
            </Link>
            {t("accessMiddle")}
            <Link href={DEVELOPERS_PATH} prefetch={false}>
              {t("hubLink")}
            </Link>
            {t("accessAfter")}
          </p>
        </div>
        <div
          className={`${shared.wrap} ${styles.layout}`}
          data-section="reference"
        >
          <DocsNav />
          <div className={styles.cards}>
            <GenericCard baseUrl={baseUrl} sampleModelId={sampleModelId} />
            <CursorCard cursorBaseUrl={deriveCursorBaseUrl(baseUrl)} />
            <ModelsCard
              minorUnits={prices?.minorUnits ?? RUB_MINOR_UNITS}
              models={prices?.models ?? null}
              providerOrder={PROVIDER_ORDER}
            />
            <LimitsCard
              bodyMegabytes={MAX_REQUEST_BODY_MEGABYTES}
              maxKeys={MAX_ACTIVE_API_KEYS}
              parallelRequests={API_TURN_SLOT_LIMIT}
              perAccountPerMinute={PUBLIC_API_ACCOUNT_LIMIT}
              perKeyPerMinute={PUBLIC_API_KEY_LIMIT}
            />
            <UnsupportedCard />
            <PromptCacheCard />
            <AnswerErrorsCard />
            <ErrorsCard />
          </div>
        </div>
      </SitePage>
    </>
  );
}
