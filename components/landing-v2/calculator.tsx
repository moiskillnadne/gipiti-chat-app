"use client";

import { type CSSProperties, type ReactElement, useRef, useState } from "react";

import { track } from "@/client/shared/analytics/analytics";
import { landingV2Price } from "@/lib/marketing/landing-v2-content";
import {
  type CalculatorItem,
  formatPriceRub,
  getRemainingRub,
} from "@/lib/marketing/landing-v2-prices";

import styles from "./price.module.css";

type CalculatorProps = {
  items: CalculatorItem[];
  budgetRub: number;
};

export const Calculator = ({
  items,
  budgetRub,
}: CalculatorProps): ReactElement => {
  const [counts, setCounts] = useState(() =>
    items.map((item) => item.initialCount)
  );
  const remaining = getRemainingRub(budgetRub, items, counts);
  const texts = landingV2Price.calculator;

  // Once per page view: the first slider move says the calculator was used.
  const hasReportedUse = useRef(false);

  const setCount = (index: number, count: number): void => {
    if (!hasReportedUse.current) {
      hasReportedUse.current = true;
      track("landing_calculator_used", {});
    }
    setCounts((current) =>
      current.map((value, position) => (position === index ? count : value))
    );
  };

  return (
    <div className={styles.calculator}>
      <h3>{texts.title}</h3>
      {items.map((item, index) => {
        const inputId = `calculator-${item.id}`;
        const filled = `${(counts[index] / item.max) * 100}%`;
        return (
          <div className={styles.row} key={item.id}>
            <label htmlFor={inputId}>{item.label}</label>
            <output htmlFor={inputId}>{counts[index]}</output>
            <small>{item.detail}</small>
            <small>
              {formatPriceRub(item.priceRub)} {texts.perItem}
            </small>
            <input
              id={inputId}
              max={item.max}
              min={0}
              onChange={(event) => setCount(index, Number(event.target.value))}
              step={item.step}
              style={{ "--filled": filled } as CSSProperties}
              type="range"
              value={counts[index]}
            />
          </div>
        );
      })}
      <div aria-live="polite" className={styles.total}>
        <span>{remaining >= 0 ? texts.left : texts.missing}</span>
        <span data-testid="calculator-total">
          {formatPriceRub(Math.abs(remaining))}
        </span>
      </div>
      <p className={styles.note}>{texts.note}</p>
    </div>
  );
};
