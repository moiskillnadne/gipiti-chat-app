"use client";

import type {
  DetailsHTMLAttributes,
  ReactElement,
  SyntheticEvent,
} from "react";

import { track } from "@/client/shared/analytics/analytics";

type TrackedDetailsProps = DetailsHTMLAttributes<HTMLDetailsElement> & {
  /** The `page` and `question` of `faq_opened`. */
  page: string;
  question: string;
};

/**
 * A question of a FAQ. Native `details`: it opens without scripts; the script
 * only reports it.
 */
export const TrackedDetails = ({
  page,
  question,
  children,
  ...attributes
}: TrackedDetailsProps): ReactElement => {
  const reportOpening = (event: SyntheticEvent<HTMLDetailsElement>): void => {
    if (event.currentTarget.open) {
      track("faq_opened", { page, question });
    }
  };

  return (
    <details {...attributes} onToggle={reportOpening}>
      {children}
    </details>
  );
};
