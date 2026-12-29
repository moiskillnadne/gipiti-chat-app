import { useTranslations } from "@/lib/i18n/translate";

import styles from "./external.module.css";

const EMAIL_SLOT = "\u0000";

/** The heading of a finishing page, with the address set apart. */
export function StepHeading({
  title,
  leadKey,
  service,
  email,
}: {
  title: string;
  /** A key of `auth.external` whose text names the service. */
  leadKey?: string;
  service: string;
  email?: string;
}) {
  const t = useTranslations("auth.external");
  const [before, after] = leadKey
    ? t(leadKey, { service, email: EMAIL_SLOT }).split(EMAIL_SLOT)
    : [];

  return (
    <>
      <h1 className={styles.title}>{title}</h1>
      {before !== undefined && (
        <p className={styles.lead}>
          {before}
          {after !== undefined && (
            <>
              <strong className="ym-hide-content">{email}</strong>
              {after}
            </>
          )}
        </p>
      )}
    </>
  );
}
