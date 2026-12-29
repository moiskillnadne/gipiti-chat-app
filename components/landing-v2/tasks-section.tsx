import type { ReactElement } from "react";
import shared from "@/components/site-v2/shared.module.css";
import { landingV2TasksSection } from "@/lib/marketing/landing-v2-content";
import { ContractTask } from "./task-contract";
import { ClipTask, PictureTask } from "./task-media";
import { LetterTask, SearchTask } from "./task-texts";
import styles from "./tasks.module.css";

export const TasksSection = (): ReactElement => (
  <section
    className={`${shared.wrap} ${shared.section}`}
    data-section="tasks"
    id="features"
  >
    <h2 className={shared.heading}>{landingV2TasksSection.title}</h2>
    <p className={`${shared.lead} ${styles.lead}`}>
      {landingV2TasksSection.lead}
    </p>
    <ContractTask />
    <div className={styles.pair}>
      <PictureTask />
      <ClipTask />
    </div>
    <div className={`${styles.pair} ${styles.reversed}`}>
      <LetterTask />
      <SearchTask />
    </div>
  </section>
);
