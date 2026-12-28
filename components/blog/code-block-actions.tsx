"use client";

import { CheckIcon, CopyIcon, DownloadIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const COPIED_MARK_MS = 2000;
const BUTTON_CLASS =
  "cursor-pointer p-1 text-muted-foreground transition-all hover:text-foreground";

type CodeBlockActionsProps = {
  code: string;
  fileName: string;
  downloadLabel: string;
  copyLabel: string;
};

/** Download and copy buttons of a code block: all of it that needs a script. */
export const CodeBlockActions = ({
  code,
  fileName,
  downloadLabel,
  copyLabel,
}: CodeBlockActionsProps) => {
  const [isCopied, setIsCopied] = useState(false);
  const timeoutRef = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timeoutRef.current), []);

  const handleDownload = () => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setIsCopied(true);
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(
        () => setIsCopied(false),
        COPIED_MARK_MS
      );
    } catch {
      // The browser refused the clipboard: the unchanged icon says so.
      setIsCopied(false);
    }
  };

  const Icon = isCopied ? CheckIcon : CopyIcon;

  return (
    <>
      <button
        aria-label={downloadLabel}
        className={BUTTON_CLASS}
        onClick={handleDownload}
        title={downloadLabel}
        type="button"
      >
        <DownloadIcon size={14} />
      </button>
      <button
        aria-label={copyLabel}
        className={BUTTON_CLASS}
        onClick={handleCopy}
        title={copyLabel}
        type="button"
      >
        <Icon size={14} />
      </button>
    </>
  );
};
