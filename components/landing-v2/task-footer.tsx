import type { ReactElement, ReactNode } from "react";

import type { LandingRepeat } from "@/lib/marketing/landing-v2-content";

import { RepeatButton } from "./repeat-button";
import styles from "./tasks.module.css";

/** The action of a task card and the model that does it. */
export const TaskFooter = ({
  example,
  model,
}: {
  example: LandingRepeat;
  model?: ReactNode;
}): ReactElement => (
  <div className={styles.go}>
    <RepeatButton example={example} />
    <span>{model ?? example.modelName}</span>
  </div>
);
