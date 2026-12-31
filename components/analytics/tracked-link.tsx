"use client";

import Link from "next/link";
import type { ComponentProps, MouseEvent, ReactElement } from "react";

import { track } from "@/client/shared/analytics/analytics";

/** Every place a sign-up link is tracked from; a typo fails the typecheck. */
export type SignupPlacement =
  | "landing_nav"
  | "landing_mobile_menu"
  | "landing_hero"
  | "landing_pricing"
  | "landing_cta"
  | "landing_benefits"
  | "landing_features"
  | "landing_footer"
  | "models_hero"
  | "models_type_hero"
  | "models_cta"
  | "model_landing_hero"
  | "model_landing_cta"
  | "developers_hero"
  | "developers_cta"
  | "task_landing_hero"
  | "task_landing_cta"
  | "referral_landing"
  | "blog_cta";

type TrackedLinkProps = ComponentProps<typeof Link> & {
  placement: SignupPlacement;
};

/** A `next/link` that reports `signup_cta_clicked` before it navigates. */
export const TrackedLink = ({
  placement,
  onClick,
  ...linkProps
}: TrackedLinkProps): ReactElement => {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    track("signup_cta_clicked", { placement });
    onClick?.(event);
  };

  return <Link {...linkProps} onClick={handleClick} />;
};
