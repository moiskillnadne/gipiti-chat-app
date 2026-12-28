import keysStyles from "@/components/api-docs/api-keys.module.css";
import dash from "@/components/billing/dashboard.module.css";
import {
  buildCurlSnippet,
  buildSdkSnippet,
} from "@/lib/api-docs/code-snippets";
import { getTranslations } from "@/lib/i18n/server-translate";
import { DocsCodeBlock } from "./docs-code-block";
import { RichLine } from "./rich-line";
import { UrlField } from "./url-field";

type GenericCardProps = {
  baseUrl: string;
  /** The model id the samples send. */
  sampleModelId: string;
};

/** Settings for any OpenAI-compatible app, and two samples to try. */
export async function GenericCard({
  baseUrl,
  sampleModelId,
}: GenericCardProps) {
  const t = await getTranslations("apiKeys.docs.generic");

  return (
    <section aria-labelledby="docs-generic-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-generic-title">
          {t("title")}
        </h2>
        <span className={dash.cardMeta}>{t("meta")}</span>
      </div>
      <UrlField
        copiedLabel={t("copied")}
        copyLabel={t("copy")}
        label={t("baseUrl")}
        url={baseUrl}
      />
      <div className={keysStyles.kv}>
        <span className={keysStyles.kvKey}>{t("key")}</span>
        <span className={keysStyles.kvValue}>
          <RichLine message={t("keyHint")} />
        </span>
      </div>
      <div className={keysStyles.kv}>
        <span className={keysStyles.kvKey}>{t("model")}</span>
        <span className={keysStyles.kvValue}>{t("modelHint")}</span>
      </div>
      <DocsCodeBlock
        code={buildCurlSnippet(baseUrl, sampleModelId)}
        title={t("curlTitle")}
      />
      <DocsCodeBlock
        code={buildSdkSnippet(baseUrl, sampleModelId)}
        title={t("sdkTitle")}
      />
    </section>
  );
}
