import type { ReactElement } from "react";
import shared from "@/components/site-v2/shared.module.css";
import {
  landingV2Examples,
  landingV2TasksSection,
} from "@/lib/marketing/landing-v2-content";
import { TaskFooter } from "./task-footer";
import styles from "./tasks.module.css";

const lowerFirst = (text: string): string =>
  text.charAt(0).toLowerCase() + text.slice(1);

export const LetterTask = (): ReactElement => {
  const { letter } = landingV2TasksSection;
  const example = landingV2Examples.tasks.letter;

  return (
    <div className={styles.card}>
      <div className={`${styles.frame} ${styles.textFrame}`}>
        <div className={styles.bubble}>
          <span className={shared.desktopOnly}>{example.request}</span>
          <span className={shared.phoneOnly}>{example.requestShort}</span>
        </div>
        <div className={`${styles.answer} ${styles.fading}`}>
          {example.answer.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </div>
      <h3>{letter.title}</h3>
      <p className={styles.description}>{letter.text}</p>
      <TaskFooter example={letter.repeat} />
    </div>
  );
};

export const SearchTask = (): ReactElement => {
  const { search } = landingV2TasksSection;
  const example = landingV2Examples.tasks.search;

  return (
    <div className={styles.card}>
      <div className={`${styles.frame} ${styles.textFrame}`}>
        <div className={styles.bubble}>{example.question}</div>
        <ul className={styles.checklist}>
          {example.checklist.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <div className={styles.answer}>
          {/* Phones show the list above instead of this sentence of it. */}
          <p className={styles.fullAnswer}>{`${example.checklist
            .map((item, index) => (index === 0 ? item : lowerFirst(item)))
            .join(", ")}.`}</p>
          <p>{example.note}</p>
        </div>
        <div className={styles.sources}>
          {example.sources.map((source) => (
            <span key={source}>{source}</span>
          ))}
        </div>
      </div>
      <h3>{search.title}</h3>
      <p className={styles.description}>{search.text}</p>
      <TaskFooter example={search.repeat} />
    </div>
  );
};
