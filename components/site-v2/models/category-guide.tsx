import Link from "next/link";
import type { ReactElement } from "react";

import { SectionHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import {
  type CategoryGuide,
  getGuideModelLinks,
} from "@/lib/marketing/category-guides";

import styles from "./category-guide.module.css";

export const CategoryGuideSection = ({
  guide,
}: {
  guide: CategoryGuide;
}): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section} ${styles.guide}`}
    data-section="guide"
  >
    <div>
      <SectionHeading title={guide.tasksTitle} />
      <p>{guide.tasksLead}</p>
      <ul className={styles.tasks}>
        {guide.tasks.map((task) => (
          <li key={task}>{task}</li>
        ))}
      </ul>
    </div>
    <div>
      <SectionHeading title={guide.modelsTitle} />
      <ul>
        {getGuideModelLinks(guide).map((model) => (
          <li key={model.href}>
            <Link
              className={`${shared.textLink} ${shared.inlineLink}`}
              href={model.href}
              prefetch={false}
            >
              {model.name}
            </Link>{" "}
            — {model.note}
          </li>
        ))}
      </ul>
      <p>{guide.modelsNote}</p>
    </div>
  </section>
);
