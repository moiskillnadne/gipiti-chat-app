"use client";

import Link from "next/link";
import dash from "@/app/subscription/_components/dashboard.module.css";
import { useTranslations } from "@/lib/i18n/translate";
import { DOCS_PATH } from "../_lib/paths";
import { splitCodeSegments } from "../_lib/split-code-segments";
import styles from "./api-keys.module.css";
import { CopyButton } from "./copy-button";
import { ArrowRightLineIcon } from "./key-icons";
import { useCopyToClipboard } from "./use-copy-to-clipboard";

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
