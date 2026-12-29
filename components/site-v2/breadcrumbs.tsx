import Link from "next/link";
import type { ReactElement } from "react";

import { siteBreadcrumbs } from "@/lib/marketing/site-v2-content";

import styles from "./breadcrumbs.module.css";
import shared from "./shared.module.css";

/** A step of the trail; the last one, the current page, has no `href`. */
export type Crumb = { label: string; href?: string };

/** The trail above a page's heading. It starts from the home page by itself. */
export const Breadcrumbs = ({
  items,
}: {
  items: readonly Crumb[];
}): ReactElement => (
  <nav
    aria-label={siteBreadcrumbs.label}
    className={`${shared.wrap} ${styles.trail}`}
  >
    <ol>
      {[siteBreadcrumbs.home, ...items].map(({ label, href }) => (
        <li key={label}>
          {href ? (
            <Link href={href} prefetch={false}>
              {label}
            </Link>
          ) : (
            <span aria-current="page">{label}</span>
          )}
        </li>
      ))}
    </ol>
  </nav>
);
