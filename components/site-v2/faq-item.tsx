import { Plus } from "lucide-react";
import type { ReactElement } from "react";

import { TrackedDetails } from "@/components/analytics/tracked-details";

export type FaqEntry = { id: string; question: string; answer: string };

type FaqItemProps = {
  item: FaqEntry;
  /** The `page` of `faq_opened`; without it nothing is sent. */
  trackingPage?: string;
};

export const FaqItem = ({ item, trackingPage }: FaqItemProps): ReactElement => {
  const content = (
    <>
      <summary>
        {item.question}
        <Plus aria-hidden="true" size={20} />
      </summary>
      <p>{item.answer}</p>
    </>
  );

  return trackingPage ? (
    <TrackedDetails page={trackingPage} question={item.id}>
      {content}
    </TrackedDetails>
  ) : (
    <details>{content}</details>
  );
};
