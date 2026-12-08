import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import keysStyles from "../../_components/api-keys.module.css";
import { buildCurlSnippet, buildSdkSnippet } from "../_lib/code-snippets";
import { CopyValue } from "./copy-value";
import { DocsCodeBlock } from "./docs-code-block";
import { RichLine } from "./rich-line";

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
      <div className={keysStyles.kv}>
        <span className={keysStyles.kvKey}>{t("baseUrl")}</span>
        <span className={keysStyles.kvValue}>
          <span className={keysStyles.mono} translate="no">
            {baseUrl}
          </span>
          <CopyValue
            copiedLabel={t("copied")}
            idleLabel={t("copy")}
            value={baseUrl}
          />
        </span>
      </div>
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
