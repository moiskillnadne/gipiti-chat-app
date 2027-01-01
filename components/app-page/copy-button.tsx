"use client";

import { type ReactElement, useEffect, useState } from "react";

import styles from "./app-page.module.css";

const COPIED_SHOWN_MS = 2000;

type CopyState = "idle" | "copied" | "failed";

/** Absent without JavaScript, where it could do nothing. */
export const CopyButton = ({
  value,
  labels,
  className,
}: {
  value: string;
  labels: { copy: string; copied: string; failed: string };
  className: string;
}): ReactElement | null => {
  const [isMounted, setIsMounted] = useState(false);
  const [state, setState] = useState<CopyState>("idle");

  useEffect(() => setIsMounted(true), []);

  useEffect(() => {
    if (state !== "copied") {
      return;
    }
    const timer = setTimeout(() => setState("idle"), COPIED_SHOWN_MS);

    return () => clearTimeout(timer);
  }, [state]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      // No clipboard access: the text beside the button can be selected.
      setState("failed");
    }
  };

  if (!isMounted) {
    return null;
  }

  return (
    <>
      <button className={className} onClick={copy} type="button">
        {state === "copied" ? labels.copied : labels.copy}
      </button>
      {state === "failed" && (
        <p className={styles.copyError} role="alert">
          {labels.failed}
        </p>
      )}
    </>
  );
};
