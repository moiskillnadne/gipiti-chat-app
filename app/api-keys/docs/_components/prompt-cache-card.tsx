import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

const LINE_KEYS = [
  "what",
  "firstWrite",
  "price",
  "stable",
  "lifetime",
  "usage",
] as const;

/** What the prompt cache is, how to keep it working and where its use shows. */
export async function PromptCacheCard() {
  const t = await getTranslations("apiKeys.docs.promptCache");

  return (
    <section aria-labelledby="docs-prompt-cache-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-prompt-cache-title">
          {t("title")}
        </h2>
      </div>
      <ul className={styles.list}>
        {LINE_KEYS.map((lineKey) => (
          <li key={lineKey}>
            <RichLine message={t(lineKey)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
