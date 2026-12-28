"use client";

import { track } from "@/client/shared/analytics/analytics";
import type { SignupPlacement } from "@/components/analytics/tracked-link";

const BLOG_PLACEMENT: SignupPlacement = "blog_cta";

const trackSignupClick = (): void => {
  track("signup_cta_clicked", { placement: BLOG_PLACEMENT });
};

/** A plain `<a>`: sign-up must load as a full page, and the click is reported. */
export const BlogSignupLink = ({ label }: { label: string }) => (
  <a className="blog-btn" href="/register" onClick={trackSignupClick}>
    {label}
  </a>
);
