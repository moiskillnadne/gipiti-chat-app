import dash from "@/app/subscription/_components/dashboard.module.css";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./docs.module.css";
import { RichLine } from "./rich-line";

type LimitsCardProps = {
  maxKeys: number;
  /** Requests per minute for one key. */
  perKeyPerMinute: number;
  /** Requests per minute for one account. */
  perAccountPerMinute: number;
  /** Requests in flight at once per account. */
  parallelRequests: number;
  /** The request body cap in whole megabytes. */
  bodyMegabytes: number;
};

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
export async function LimitsCard({
  maxKeys,
  perKeyPerMinute,
  perAccountPerMinute,
  parallelRequests,
  bodyMegabytes,
}: LimitsCardProps) {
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
            <RichLine
              message={t(limitKey, {
                perKey: perKeyPerMinute,
                perAccount: perAccountPerMinute,
                parallel: parallelRequests,
                megabytes: bodyMegabytes,
              })}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
