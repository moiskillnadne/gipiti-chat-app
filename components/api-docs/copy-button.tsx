"use client";

import styles from "./api-keys.module.css";
import { CopyIcon } from "./key-icons";

type CopyButtonProps = {
  isCopied: boolean;
  onCopy: () => void;
  /** Text for the idle state. */
  idleLabel: string;
  /** Text for the moment after a successful copy. */
  copiedLabel: string;
  /** An accessible name that says what is copied; the visible text is used when absent. */
  ariaLabel?: string;
  className?: string;
};

/**
 * A copy button. Each state is its own element, so a page translator that
 * rewrites one text node cannot break the swap between them.
 */
export function CopyButton({
  isCopied,
  onCopy,
  idleLabel,
  copiedLabel,
  ariaLabel,
  className = styles.copy,
}: CopyButtonProps) {
  return (
    <button
      aria-label={ariaLabel}
      className={className}
      onClick={onCopy}
      type="button"
    >
      <CopyIcon />
      {isCopied ? <span>{copiedLabel}</span> : <span>{idleLabel}</span>}
    </button>
  );
}
