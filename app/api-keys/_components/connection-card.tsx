"use client";

import Link from "next/link";
import { DOCS_PATH } from "@/app/account/api-keys/_lib/paths";
import styles from "@/components/api-docs/api-keys.module.css";
import { CopyButton } from "@/components/api-docs/copy-button";
import { ArrowRightLineIcon } from "@/components/api-docs/key-icons";
import { useCopyToClipboard } from "@/components/api-docs/use-copy-to-clipboard";
import dash from "@/components/billing/dashboard.module.css";
import { splitCodeSegments } from "@/lib/api-docs/split-code-segments";
import { useTranslations } from "@/lib/i18n/translate";

type ConnectionCardProps = { baseUrl: string };

/** A line of text with the `code` pieces of the message rendered as code. */
function RichLine({ message }: { message: string }) {
  return (
    <span>
      {splitCodeSegments(message).map((segment) =>
        segment.isCode ? (
          <code className={styles.inlineCode} key={segment.text}>
            {segment.text}
          </code>
        ) : (
          <span key={segment.text}>{segment.text}</span>
        )
      )}
    </span>
  );
}

export function ConnectionCard({ baseUrl }: ConnectionCardProps) {
  const t = useTranslations("apiKeys.connection");
  const { isCopied, copy } = useCopyToClipboard();

  return (
    <section aria-labelledby="api-keys-connection-title" className={dash.card}>
      <div className={dash.cardHead}>
        <h2 className={dash.cardTitle} id="api-keys-connection-title">
          {t("title")}
        </h2>
        <span className={dash.cardMeta}>{t("meta")}</span>
      </div>

      <div className={styles.kv}>
        <span className={styles.kvKey}>{t("baseUrl")}</span>
        <span className={styles.kvValue}>
          <span className={styles.mono} translate="no">
            {baseUrl}
          </span>
          <CopyButton
            copiedLabel={t("copied")}
            idleLabel={t("copy")}
            isCopied={isCopied}
            onCopy={() => copy(baseUrl)}
          />
        </span>
      </div>
      <div className={styles.kv}>
        <span className={styles.kvKey}>{t("key")}</span>
        <span className={styles.kvValue}>
          <RichLine message={t("keyHint")} />
        </span>
      </div>
      <div className={styles.kv}>
        <span className={styles.kvKey}>{t("model")}</span>
        <span className={styles.kvValue}>
          <RichLine message={t("modelHint")} />
        </span>
      </div>

      <Link className={styles.docsLink} href={DOCS_PATH}>
        {t("docsLink")}
        <ArrowRightLineIcon />
      </Link>
    </section>
  );
}
