"use client";

import keysStyles from "@/components/api-docs/api-keys.module.css";
import { CheckMarkIcon, CopyIcon } from "@/components/api-docs/key-icons";
import { useCopyToClipboard } from "@/components/api-docs/use-copy-to-clipboard";

type CopyIdButtonProps = {
  value: string;
  /** The accessible name, which says what is copied. */
  ariaLabel: string;
};

/** An icon-only copy button for a model id; the icon turns to a check for a moment. */
export function CopyIdButton({ value, ariaLabel }: CopyIdButtonProps) {
  const { isCopied, copy } = useCopyToClipboard();

  return (
    <button
      aria-label={ariaLabel}
      className={keysStyles.copy}
      onClick={() => copy(value)}
      type="button"
    >
      {isCopied ? <CheckMarkIcon /> : <CopyIcon />}
    </button>
  );
}
