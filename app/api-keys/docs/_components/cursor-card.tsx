import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import keysStyles from "../../_components/api-keys.module.css";
import { CopyValue } from "./copy-value";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

type CursorCardProps = { cursorBaseUrl: string };

const STEP_KEYS = ["step1", "step2", "step3"] as const;

/** The three steps in Cursor, and the address Cursor needs. */
export async function CursorCard({ cursorBaseUrl }: CursorCardProps) {
  const t = await getTranslations("apiKeys.docs.cursor");
  const tGeneric = await getTranslations("apiKeys.docs.generic");

  return (
    <section aria-labelledby="docs-cursor-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-cursor-title">
          {t("title")}
        </h2>
        <span className={dash.cardMeta}>{t("meta")}</span>
      </div>
      <ol className={styles.steps}>
        {STEP_KEYS.map((stepKey) => (
          <li key={stepKey}>
            <RichLine message={t(stepKey)} />
          </li>
        ))}
      </ol>
      <div className={keysStyles.kv}>
        <span className={keysStyles.kvKey}>{t("urlLabel")}</span>
        <span className={keysStyles.kvValue}>
          <span className={keysStyles.mono} translate="no">
            {cursorBaseUrl}
          </span>
          <CopyValue
            copiedLabel={tGeneric("copied")}
            idleLabel={tGeneric("copy")}
            value={cursorBaseUrl}
          />
        </span>
      </div>
      <p className={styles.note}>
        <RichLine message={t("urlNote")} />
      </p>
    </section>
  );
}
