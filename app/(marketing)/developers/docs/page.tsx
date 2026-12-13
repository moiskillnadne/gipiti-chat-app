import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AnswerErrorsCard } from "@/app/api-keys/docs/_components/answer-errors-card";
import { CursorCard } from "@/app/api-keys/docs/_components/cursor-card";
import styles from "@/app/api-keys/docs/_components/docs.module.css";
import { ErrorsCard } from "@/app/api-keys/docs/_components/errors-card";
import { GenericCard } from "@/app/api-keys/docs/_components/generic-card";
import { LimitsCard } from "@/app/api-keys/docs/_components/limits-card";
import { ModelsCard } from "@/app/api-keys/docs/_components/models-card";
import { PromptCacheCard } from "@/app/api-keys/docs/_components/prompt-cache-card";
import { PROVIDER_ORDER } from "@/app/api-keys/docs/_lib/provider-order";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { deriveCursorBaseUrl } from "@/lib/api-docs/cursor-base-url";
import {
  MAX_REQUEST_BODY_MEGABYTES,
  PUBLIC_API_ACCOUNT_LIMIT,
  PUBLIC_API_KEY_LIMIT,
} from "@/lib/api-docs/public-api-limits";
import { API_TURN_SLOT_LIMIT, RUB_MINOR_UNITS } from "@/lib/billing/constants";
import { IS_DEVELOPERS_SECTION_ENABLED } from "@/lib/marketing/developers-config";
import {
  developersDocsMetadata,
  developersMetadata,
  FEATURED_PRICE_MODEL_IDS,
} from "@/lib/marketing/developers-content";
import { buildBreadcrumbJsonLd } from "@/lib/marketing/developers-json-ld";
import { pickSampleModelId } from "@/lib/marketing/developers-prices";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { getPublicApiBaseUrl } from "@/server/modules/api-keys/get-public-api-base-url";
import { MAX_ACTIVE_API_KEYS } from "@/server/modules/api-keys/policy";

import { loadPublicPrices } from "../_lib/load-public-prices";
import developersStyles from "../developers.module.css";
import { DocsPublicHeader } from "./_components/docs-public-header";
import { UnsupportedCard } from "./_components/unsupported-card";

export const dynamic = "force-static";
export const revalidate = 3600;

const canonicalUrl = `https://gipiti.ru${developersDocsMetadata.path}`;

export const metadata: Metadata = {
  title: { absolute: developersDocsMetadata.title },
  description: developersDocsMetadata.description,
  alternates: { canonical: canonicalUrl },
  openGraph: {
    type: "website",
    title: developersDocsMetadata.title,
    description: developersDocsMetadata.description,
    url: canonicalUrl,
    images: [DEFAULT_OG_IMAGE],
  },
};

const breadcrumbJsonLd = buildBreadcrumbJsonLd([
  { name: developersMetadata.breadcrumbName, path: developersMetadata.path },
  {
    name: developersDocsMetadata.breadcrumbName,
    path: developersDocsMetadata.path,
  },
]);

export default async function DevelopersDocsPage() {
  if (!IS_DEVELOPERS_SECTION_ENABLED) {
    notFound();
  }

  const prices = await loadPublicPrices();
  const baseUrl = getPublicApiBaseUrl();
  const sampleModelId = pickSampleModelId(
    prices?.models ?? null,
    FEATURED_PRICE_MODEL_IDS
  );

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{ __html: toJsonLdString(breadcrumbJsonLd) }}
        type="application/ld+json"
      />

      <div className="min-h-screen bg-zinc-950">
        <LandingNav />
        <main className="pt-20">
          <div className={developersStyles.darkScope}>
            <DocsPublicHeader />
            <div className={styles.layout}>
              <div className={styles.column}>
                <CursorCard cursorBaseUrl={deriveCursorBaseUrl(baseUrl)} />
                <GenericCard baseUrl={baseUrl} sampleModelId={sampleModelId} />
                <UnsupportedCard />
              </div>
              <div className={styles.column}>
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
              </div>
            </div>
            <PromptCacheCard />
            <AnswerErrorsCard />
            <ErrorsCard />
          </div>
        </main>
        <LandingFooter />
      </div>
    </>
  );
}
