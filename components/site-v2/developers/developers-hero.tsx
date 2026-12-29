import Link from "next/link";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import { API_KEY_ENV_NAME } from "@/lib/api-docs/code-snippets";
import { getTranslations } from "@/lib/i18n/server-translate";
import {
  developersCodeSection,
  developersHero,
} from "@/lib/marketing/developers-content";

import { PageHeading } from "../headings";
import shared from "../shared.module.css";
import { CodeTabs } from "./code-tabs";
import styles from "./developers.module.css";

type DevelopersHeroProps = {
  baseUrl: string;
  curlSnippet: string;
  sdkSnippet: string;
};

const CODE_HEADING_ID = "developers-code";

/** The page's heading beside the two request samples. */
export const DevelopersHero = async ({
  baseUrl,
  curlSnippet,
  sdkSnippet,
}: DevelopersHeroProps): Promise<ReactElement> => {
  const t = await getTranslations("apiKeys.docs.generic");
  const samples = [
    { title: developersCodeSection.sdkTitle, code: sdkSnippet },
    { title: developersCodeSection.curlTitle, code: curlSnippet },
  ].map((sample) => ({
    ...sample,
    copyAriaLabel: t("copyCodeAria", { title: sample.title }),
  }));

  return (
    <section className={`${shared.wrap} ${styles.hero}`} data-section="hero">
      <div>
        <PageHeading
          isUnderBreadcrumbs
          lead={developersHero.lede}
          title={developersHero.title}
        />
        <div className={styles.actions}>
          <TrackedLink
            className={`${shared.button} ${shared.accent}`}
            href={developersHero.primaryAction.href}
            placement="developers_hero"
            prefetch={false}
          >
            {developersHero.primaryAction.label}
          </TrackedLink>
          <Link
            className={`${shared.button} ${shared.soft}`}
            href={developersHero.secondaryAction.href}
          >
            {developersHero.secondaryAction.label}
          </Link>
        </div>
      </div>
      <div className={styles.code}>
        <h2 id={CODE_HEADING_ID}>{developersCodeSection.title}</h2>
        <p>{developersCodeSection.lede}</p>
        <CodeTabs
          copiedLabel={t("copied")}
          copyLabel={t("copy")}
          labelledBy={CODE_HEADING_ID}
          markers={[baseUrl, API_KEY_ENV_NAME]}
          samples={samples}
        />
      </div>
    </section>
  );
};
