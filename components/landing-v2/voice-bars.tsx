import type { ReactElement } from "react";

import styles from "./more.module.css";

const BAR_COUNT = 26;

/** A drawn voice level: fixed heights and offsets, so the render is stable. */
const BARS = Array.from({ length: BAR_COUNT }, (_, index) => ({
  id: `bar-${index}`,
  height: (0.35 + 0.65 * Math.abs(Math.sin(index * 1.7))).toFixed(2),
  delay: `${-(index * 137) % 1100}ms`,
}));

export const VoiceBars = (): ReactElement => (
  <div aria-hidden="true" className={styles.bars}>
    {BARS.map((bar) => (
      <i
        key={bar.id}
        style={{
          animationDelay: bar.delay,
          transform: `scaleY(${bar.height})`,
        }}
      />
    ))}
  </div>
);
