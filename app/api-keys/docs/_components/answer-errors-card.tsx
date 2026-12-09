import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

const LINE_KEYS = [
  "what",
  "when",
  "header",
  "models",
  "structured",
  "warning",
] as const;

/** The "errors as answer" option of a key and the header that marks it. */
export async function AnswerErrorsCard() {
  const t = await getTranslations("apiKeys.docs.answerErrors");

  return (
    <section aria-labelledby="docs-answer-errors-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-answer-errors-title">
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
