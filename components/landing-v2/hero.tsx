import type { ReactElement } from "react";
import shared from "@/components/site-v2/shared.module.css";
import { landingV2Hero } from "@/lib/marketing/landing-v2-content";
import { AppWindow } from "./app-window";
import styles from "./hero.module.css";
import { PromptField } from "./prompt-field";
import { TaskTabs } from "./task-tabs";

export const Hero = (): ReactElement => (
  <>
    <section
      className={`${styles.hero} ${shared.wrap}`}
      data-section="hero"
      id="start"
    >
      <h1>{landingV2Hero.title}</h1>
      <p className={styles.subtitle}>
        {landingV2Hero.lead}
        <span className={shared.desktopOnly}>{landingV2Hero.leadDesktop}</span>
        <span className={shared.phoneOnly}>{landingV2Hero.leadMobile}</span>
      </p>
      <PromptField />
      <TaskTabs />
      <p className={styles.note}>{landingV2Hero.note}</p>
    </section>
    <AppWindow />
  </>
);
