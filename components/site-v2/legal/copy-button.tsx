"use client";

import { type ReactElement, useEffect, useRef, useState } from "react";

const COPIED_MS = 1800;

type CopyButtonProps = {
  value: string;
  label: string;
  copiedLabel: string;
  className: string;
};

export const CopyButton = ({
  value,
  label,
  copiedLabel,
  className,
}: CopyButtonProps): ReactElement => {
  const [isCopied, setIsCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // No clipboard or no permission: the address beside can be selected.
      return;
    }
    setIsCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIsCopied(false), COPIED_MS);
  };

  return (
    <button
      aria-live="polite"
      className={className}
      onClick={copy}
      type="button"
    >
      {isCopied ? copiedLabel : label}
    </button>
  );
};
