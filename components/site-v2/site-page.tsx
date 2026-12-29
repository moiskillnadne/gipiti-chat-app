import type { ReactElement, ReactNode } from "react";

import shared from "./shared.module.css";
import { SiteFooter } from "./site-footer";
import { SiteHeader, type SiteHeaderProps } from "./site-header";

type SitePageProps = SiteHeaderProps & {
  pricingHref?: string;
  children: ReactNode;
};

/** The container of a new public page: header, `main`, footer. */
export const SitePage = ({
  links,
  brandHref,
  pricingHref,
  children,
}: SitePageProps): ReactElement => (
  <div className={shared.page} id="top">
    <SiteHeader brandHref={brandHref} links={links} />
    <main>{children}</main>
    <SiteFooter pricingHref={pricingHref} />
  </div>
);
