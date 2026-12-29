import Link from "next/link";
import type { ReactElement } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import shared from "@/components/site-v2/shared.module.css";
import type { SignupAction } from "@/components/site-v2/signup-action";
import {
  landingPricingLink,
  landingRegisterLink,
} from "@/lib/marketing/landing-nav-links";

import styles from "./catalog.module.css";

/** The buttons under a catalog heading: sign up, or see the price. */
export const HeroActions = ({
  placement,
}: {
  placement: SignupAction["placement"];
}): ReactElement => (
  <div className={styles.actions}>
    <TrackedLink
      className={`${shared.button} ${shared.accent}`}
      href="/register"
      placement={placement}
      prefetch={false}
    >
      {landingRegisterLink.label}
    </TrackedLink>
    <Link
      className={shared.textLink}
      href={landingPricingLink.href}
      prefetch={false}
    >
      {landingPricingLink.label}
    </Link>
  </div>
);
