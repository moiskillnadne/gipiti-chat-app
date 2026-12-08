"use client";

import keysStyles from "../../_components/api-keys.module.css";
import { CopyButton } from "../../_components/copy-button";
import { useCopyToClipboard } from "../../_components/use-copy-to-clipboard";

type CopyValueProps = {
  /** What goes on the clipboard. */
  value: string;
  idleLabel: string;
  copiedLabel: string;
  /** An accessible name that says what is copied. */
  ariaLabel?: string;
  className?: string;
};

/** A copy button for a value the page shows next to it. */
export function CopyValue({
  value,
  idleLabel,
  copiedLabel,
  ariaLabel,
  className = keysStyles.copy,
}: CopyValueProps) {
  const { isCopied, copy } = useCopyToClipboard();

  return (
    <CopyButton
      ariaLabel={ariaLabel}
      className={className}
      copiedLabel={copiedLabel}
      idleLabel={idleLabel}
      isCopied={isCopied}
      onCopy={() => copy(value)}
    />
  );
}
