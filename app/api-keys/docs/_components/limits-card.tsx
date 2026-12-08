import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

type LimitsCardProps = { maxKeys: number };

const FIXED_LIMIT_KEYS = [
  "rate",
  "parallel",
  "body",
  "endpoints",
  "choices",
  "tools",
  "unsupported",
] as const;

/** The limits and the endpoints a client can rely on. */
export async function LimitsCard({ maxKeys }: LimitsCardProps) {
  const t = await getTranslations("apiKeys.docs.limits");

  return (
    <section aria-labelledby="docs-limits-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="docs-limits-title">
          {t("title")}
        </h2>
      </div>
      <ul className={styles.list}>
        <li>{t("keys", { max: maxKeys })}</li>
        {FIXED_LIMIT_KEYS.map((limitKey) => (
          <li key={limitKey}>
            <RichLine message={t(limitKey)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
