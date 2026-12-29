import { Plus } from "lucide-react";
import type { ReactElement } from "react";

import { landingV2Faq } from "@/lib/marketing/landing-v2-content";

import styles from "./sections.module.css";
import shared from "./shared.module.css";

/** Native `details`: it opens without scripts. */
export const FaqSection = (): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section} ${styles.faq}`}
    data-section="faq"
    id="faq"
  >
    <h2 className={shared.heading}>{landingV2Faq.title}</h2>
    <div>
      {landingV2Faq.items.map((item) => (
        <details key={item.question}>
          <summary>
            {item.question}
            <Plus aria-hidden="true" size={20} />
          </summary>
          <p>{item.answer}</p>
        </details>
      ))}
    </div>
  </section>
);
