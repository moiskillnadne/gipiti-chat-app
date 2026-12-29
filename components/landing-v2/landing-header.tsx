import Link from "next/link";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import { landingV2Header } from "@/lib/marketing/landing-v2-content";

import styles from "./header.module.css";
import { MobileMenu } from "./mobile-menu";
import shared from "./shared.module.css";

export const LandingHeader = (): ReactElement => (
  <header className={styles.header} data-section="header">
    <div className={styles.bar}>
      <a className={styles.brand} href="#top">
        {landingV2Header.brand}
      </a>
      <nav aria-label={landingV2Header.navLabel} className={styles.links}>
        {landingV2Header.links.map((link) => (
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
        <MobileMenu />
      </div>
    </div>
  </header>
);
