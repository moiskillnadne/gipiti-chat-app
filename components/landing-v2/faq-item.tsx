"use client";

import { Plus } from "lucide-react";
import type { ReactElement, SyntheticEvent } from "react";

import { track } from "@/client/shared/analytics/analytics";
import type { HomeFaqItem } from "@/lib/marketing/landing-content";

const reportOpening =
  (question: string) =>
  (event: SyntheticEvent<HTMLDetailsElement>): void => {
    if (event.currentTarget.open) {
      track("faq_opened", { page: "home_v2", question });
    }
  };

/** Native `details`: it opens without scripts; the script only reports it. */
export const FaqItem = ({ item }: { item: HomeFaqItem }): ReactElement => (
  <details onToggle={reportOpening(item.id)}>
    <summary>
      {item.question}
      <Plus aria-hidden="true" size={20} />
    </summary>
    <p>{item.answer}</p>
  </details>
);
