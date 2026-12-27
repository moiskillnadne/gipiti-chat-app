"use client";

import keysStyles from "@/components/api-docs/api-keys.module.css";
import { CopyButton } from "@/components/api-docs/copy-button";
import { useCopyToClipboard } from "@/components/api-docs/use-copy-to-clipboard";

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
