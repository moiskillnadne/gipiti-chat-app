import type { ReactElement, ReactNode } from "react";

import { SitePage } from "@/components/site-v2/site-page";
import { landingV2Footer } from "@/lib/marketing/landing-v2-content";
import { siteLegalContent } from "@/lib/marketing/site-v2-legal-content";

import { ChipLink } from "../chips";
import { PageHeading } from "../headings";
import shared from "../shared.module.css";
import styles from "./legal.module.css";

type LegalShellProps = {
  /** The public address of the page, which marks its tab. */
  path: string;
  title: string;
  lead?: string;
  /** Above the tabs. */
  back?: ReactNode;
  children: ReactNode;
};

/** The frame of the four legal pages: the tabs, the heading and the content. */
export const LegalShell = ({
  path,
  title,
  lead,
  back,
  children,
}: LegalShellProps): ReactElement => (
  <div className={styles.printRoot}>
    <SitePage>
      <div className={`${shared.wrap} ${styles.body}`}>
        {back}
        <nav aria-labelledby="legal-tabs-label" className={styles.tabs}>
          <span className="sr-only" id="legal-tabs-label">
            {siteLegalContent.tabsLabel}
          </span>
          {landingV2Footer.documents.map(({ label, href }) => (
            <ChipLink href={href} isCurrent={href === path} key={href}>
              {label}
            </ChipLink>
          ))}
        </nav>
        <div className={styles.head}>
          <PageHeading lead={lead} title={title} />
        </div>
        {children}
      </div>
    </SitePage>
  </div>
);
