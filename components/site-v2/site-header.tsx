import Link from "next/link";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import { landingV2Header } from "@/lib/marketing/landing-v2-content";
import {
  type SiteNavLink,
  siteNavLinks,
} from "@/lib/marketing/site-v2-content";

import styles from "./header.module.css";
import { MobileMenu } from "./mobile-menu";
import shared from "./shared.module.css";

export type SiteHeaderProps = {
  links?: readonly SiteNavLink[];
  /** Where the name leads: the home page passes its own top. */
  brandHref?: string;
};

export const SiteHeader = ({
  links = siteNavLinks,
  brandHref = "/",
}: SiteHeaderProps): ReactElement => (
  <header className={styles.header} data-section="header">
    <div className={styles.bar}>
      <Link className={styles.brand} href={brandHref} prefetch={false}>
        {landingV2Header.brand}
      </Link>
      <nav aria-label={landingV2Header.navLabel} className={styles.links}>
        {links.map((link) => (
          <Link href={link.href} key={link.href} prefetch={false}>
            {link.label}
          </Link>
        ))}
      </nav>
      <div className={styles.actions}>
        <Link className={styles.login} href="/login" prefetch={false}>
          {landingV2Header.login}
        </Link>
        <TrackedLink
          className={`${shared.button} ${styles.register}`}
          href="/register"
          placement="landing_nav"
          prefetch={false}
        >
          {landingV2Header.register}
        </TrackedLink>
        <MobileMenu links={links} />
      </div>
    </div>
  </header>
);
