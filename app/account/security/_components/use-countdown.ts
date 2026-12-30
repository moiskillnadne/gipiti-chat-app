"use client";

import { useEffect, useState } from "react";

const TICK_MS = 500;

/** Whole seconds left until `deadline` (epoch ms), 0 once it has passed. */
export const useCountdown = (deadline: number): number => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    if (deadline <= Date.now()) {
      return;
    }
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline) {
        clearInterval(timer);
      }
    }, TICK_MS);

    return () => clearInterval(timer);
  }, [deadline]);

  return Math.max(0, Math.ceil((deadline - now) / 1000));
};
