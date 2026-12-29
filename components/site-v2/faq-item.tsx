"use client";

import { Plus } from "lucide-react";
import type { ReactElement, SyntheticEvent } from "react";

import { track } from "@/client/shared/analytics/analytics";

export type FaqEntry = { id: string; question: string; answer: string };

type FaqItemProps = {
  item: FaqEntry;
  /** The `page` of `faq_opened`; without it nothing is sent. */
  trackingPage?: string;
};

/** Native `details`: it opens without scripts; the script only reports it. */
export const FaqItem = ({ item, trackingPage }: FaqItemProps): ReactElement => {
  const reportOpening = (event: SyntheticEvent<HTMLDetailsElement>): void => {
    if (trackingPage && event.currentTarget.open) {
      track("faq_opened", { page: trackingPage, question: item.id });
    }
  };

  return (
    <details onToggle={reportOpening}>
      <summary>
        {item.question}
        <Plus aria-hidden="true" size={20} />
      </summary>
      <p>{item.answer}</p>
    </details>
  );
};
