import type { ReactElement } from "react";

import { pickableChatModels } from "@/lib/ai/pickable-models";
import {
  landingV2Hero,
  landingV2Tasks,
} from "@/lib/marketing/landing-v2-content";

import { AppWindow } from "./app-window";
import styles from "./hero.module.css";
import { PromptField } from "./prompt-field";
import shared from "./shared.module.css";
import { TaskTabs } from "./task-tabs";

const getOfferedModelIds = (): string[] => {
  const pickableIds = new Set(pickableChatModels.map((model) => model.id));
  return landingV2Tasks
    .map((task) => task.modelId)
    .filter((modelId) => pickableIds.has(modelId));
};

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
      <PromptField offeredModelIds={getOfferedModelIds()} />
      <TaskTabs />
      <p className={styles.note}>{landingV2Hero.note}</p>
    </section>
    <AppWindow />
  </>
);
