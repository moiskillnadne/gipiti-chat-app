import Link from "next/link";
import type { ReactElement } from "react";

import {
  DEVELOPERS_DOCS_PATH,
  DEVELOPERS_PATH,
  IS_DEVELOPERS_SECTION_ENABLED,
} from "@/lib/marketing/developers-config";
import { appPageLink } from "@/lib/marketing/landing-nav-links";
import { landingV2Footer } from "@/lib/marketing/landing-v2-content";
import {
  taskLandingLinks,
  taskLandingsLabel,
} from "@/lib/marketing/task-landing-links";

import styles from "./footer.module.css";

const toServiceLinks = (
  pricingHref: string
): { label: string; href: string }[] => [
  { label: landingV2Footer.pricing, href: pricingHref },
  { label: landingV2Footer.blog, href: "/blog" },
  // The developers pages are a 404 until that section is launched.
  ...(IS_DEVELOPERS_SECTION_ENABLED
    ? [
        { label: "API", href: DEVELOPERS_PATH },
        { label: landingV2Footer.docs, href: DEVELOPERS_DOCS_PATH },
      ]
    : []),
  { label: landingV2Footer.app, href: appPageLink.href },
];

const LinkColumn = ({
  label,
  links,
}: {
  label: string;
  links: readonly { label: string; href: string }[];
}): ReactElement => (
  <nav aria-label={label}>
    {links.map((link) => (
      <Link href={link.href} key={link.href} prefetch={false}>
        {link.label}
      </Link>
    ))}
  </nav>
);

export const SiteFooter = ({
  pricingHref = "/#pricing",
}: {
  /** The home page passes its own section. */
  pricingHref?: string;
}): ReactElement => (
  <footer className={styles.footer} data-section="footer">
    <div>
      <div className={styles.about}>
        <b>{landingV2Footer.brand}</b>
        <p>{landingV2Footer.about}</p>
        <p>
          {landingV2Footer.owner}
          <br />
          {landingV2Footer.registration}
          <br />
          <a href={`mailto:${landingV2Footer.supportEmail}`}>
            {landingV2Footer.supportEmail}
          </a>
        </p>
      </div>
      <LinkColumn
        label={landingV2Footer.modelsLabel}
        links={landingV2Footer.modelLinks}
      />
      <LinkColumn label={taskLandingsLabel} links={taskLandingLinks} />
      <LinkColumn
        label={landingV2Footer.serviceLabel}
        links={toServiceLinks(pricingHref)}
      />
      <LinkColumn
        label={landingV2Footer.documentsLabel}
        links={landingV2Footer.documents}
      />
    </div>
  </footer>
);
