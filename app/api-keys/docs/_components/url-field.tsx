import { CopyValue } from "./copy-value";
import styles from "./docs.module.css";

type UrlFieldProps = {
  label: string;
  url: string;
  copyLabel: string;
  copiedLabel: string;
};

/** An address to paste into an app: never broken mid-word, with a copy button. */
export function UrlField({
  label,
  url,
  copyLabel,
  copiedLabel,
}: UrlFieldProps) {
  return (
    <div className={styles.urlField}>
      <span className={styles.urlLabel}>{label}</span>
      <div className={styles.urlBox}>
        <span className={styles.urlValue} translate="no">
          {url}
        </span>
        <CopyValue
          copiedLabel={copiedLabel}
          idleLabel={copyLabel}
          value={url}
        />
      </div>
    </div>
  );
}
