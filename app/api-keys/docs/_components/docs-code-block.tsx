import { getTranslations } from "@/lib/i18n/translate";
import { CopyValue } from "./copy-value";
import styles from "./docs.module.css";

type DocsCodeBlockProps = {
  title: string;
  code: string;
};

/** A titled code sample with a button that copies all of it. */
export async function DocsCodeBlock({ title, code }: DocsCodeBlockProps) {
  const t = await getTranslations("apiKeys.docs.generic");

  return (
    <>
      <div className={styles.codeTitle}>{title}</div>
      <div className={styles.codeBlock}>
        <div className={styles.codeCopy}>
          <CopyValue
            ariaLabel={t("copyCodeAria", { title })}
            copiedLabel={t("copied")}
            idleLabel={t("copy")}
            value={code}
          />
        </div>
        <pre>
          <code translate="no">{code}</code>
        </pre>
      </div>
    </>
  );
}
