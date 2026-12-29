import Link from "next/link";
import type { ReactElement } from "react";

import { providerLogos } from "@/components/icons/logos";
import shared from "@/components/site-v2/shared.module.css";
import { landingV2Developers } from "@/lib/marketing/landing-v2-content";
import styles from "./sections.module.css";

export const DevelopersLine = (): ReactElement => (
  <section
    aria-label={landingV2Developers.label}
    className={`${shared.wrap} ${styles.developers}`}
    data-section="developers"
  >
    {landingV2Developers.featured.map(({ provider, name }) => {
      const Logo = providerLogos[provider];
      return (
        <span key={provider}>
          <Logo size={22} />
          {name}
        </span>
      );
    })}
    <p>
      {landingV2Developers.andMore}
      <span className={shared.desktopOnly}>
        {landingV2Developers.restDesktop}
      </span>
      <span className={shared.phoneOnly}>{landingV2Developers.restMobile}</span>
      {landingV2Developers.tail}
      <Link
        className={`${shared.textLink} ${shared.inlineLink}`}
        href="/models"
        prefetch={false}
      >
        {landingV2Developers.link}
      </Link>
    </p>
  </section>
);
