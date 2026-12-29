import type { ReactElement } from "react";

import type { TextModelLanding } from "@/lib/marketing/model-landings/types";

import { Emphasis } from "../emphasis";
import styles from "./hero.module.css";

/** The model's answer to the question in the card beside it. */
export const ChatAnswer = ({
  landing,
}: {
  landing: TextModelLanding;
}): ReactElement => (
  <div className={styles.answer}>
    <span className={styles.who}>{landing.name}</span>
    <p>
      <Emphasis text={landing.heroChat.aiIntro} />
    </p>
    <ul>
      {landing.heroChat.aiBullets.map((bullet) => (
        <li key={bullet}>
          <Emphasis text={bullet} />
        </li>
      ))}
    </ul>
  </div>
);
