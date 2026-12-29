import Link from "next/link";
import type { ReactElement, ReactNode } from "react";

import styles from "./chips.module.css";

/** A row of filters: it wraps on a wide screen and scrolls on a phone. */
export const ChipRow = ({
  children,
}: {
  children: ReactNode;
}): ReactElement => <div className={styles.row}>{children}</div>;

/**
 * A rounded choice that is a link. For a button use `chipClassName` with
 * `aria-pressed`.
 */
export const ChipLink = ({
  href,
  isCurrent = false,
  children,
}: {
  href: string;
  isCurrent?: boolean;
  children: ReactNode;
}): ReactElement => (
  <Link
    aria-current={isCurrent ? "page" : undefined}
    className={styles.chip}
    href={href}
    prefetch={false}
  >
    {children}
  </Link>
);

export const chipClassName = styles.chip;
