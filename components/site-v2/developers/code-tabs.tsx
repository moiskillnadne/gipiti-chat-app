"use client";

import { Tabs } from "radix-ui";
import type { ReactElement } from "react";

import { CopyValue } from "@/components/api-docs/copy-value";

import styles from "./code-tabs.module.css";

export type CodeSample = {
  title: string;
  code: string;
  /** The accessible name of the copy button of this sample. */
  copyAriaLabel: string;
};

type CodeTabsProps = {
  samples: readonly CodeSample[];
  /** A line holding one of these is marked: the address and the key. */
  markers: readonly string[];
  copyLabel: string;
  copiedLabel: string;
  /** The id of the heading that names the tabs. */
  labelledBy: string;
};

const NO_SCRIPT_CSS =
  '[role="tabpanel"][data-state="inactive"] { display: block !important; }';

const toLines = (
  code: string,
  markers: readonly string[]
): { key: string; text: string; isMarked: boolean }[] => {
  const lines = code.split("\n");

  return lines.map((line, position) => ({
    // Lines repeat (blank ones), so a line is keyed by where it starts.
    key: `${lines.slice(0, position).join("\n").length}:${line}`,
    text: position === lines.length - 1 ? line : `${line}\n`,
    isMarked: markers.some((marker) => line.includes(marker)),
  }));
};

/**
 * The samples as tabs. All panels stay in the page, so every sample is in the
 * server's HTML.
 */
export const CodeTabs = ({
  samples,
  markers,
  copyLabel,
  copiedLabel,
  labelledBy,
}: CodeTabsProps): ReactElement => (
  <Tabs.Root className={styles.box} defaultValue={samples[0]?.title}>
    {/* Without scripts no tab can be chosen: show every sample. */}
    <noscript>
      <style>{NO_SCRIPT_CSS}</style>
    </noscript>
    <Tabs.List aria-labelledby={labelledBy} className={styles.list}>
      {samples.map((sample) => (
        <Tabs.Trigger
          className={styles.tab}
          key={sample.title}
          value={sample.title}
        >
          {sample.title}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
    {samples.map((sample) => (
      <Tabs.Content
        className={styles.panel}
        forceMount
        key={sample.title}
        value={sample.title}
      >
        <div className={styles.copyRow}>
          <CopyValue
            ariaLabel={sample.copyAriaLabel}
            className={styles.copy}
            copiedLabel={copiedLabel}
            idleLabel={copyLabel}
            value={sample.code}
          />
        </div>
        <pre>
          <code translate="no">
            {toLines(sample.code, markers).map((line) =>
              line.isMarked ? (
                <mark key={line.key}>{line.text}</mark>
              ) : (
                <span key={line.key}>{line.text}</span>
              )
            )}
          </code>
        </pre>
      </Tabs.Content>
    ))}
  </Tabs.Root>
);
