import type { SignupPlacement } from "@/components/analytics/tracked-link";

/** A button that leads to sign-up and is counted as `signup_cta_clicked`. */
export type SignupAction = {
  label: string;
  placement: SignupPlacement;
  /** `/register` unless it carries something, such as a model. */
  href?: string;
};
