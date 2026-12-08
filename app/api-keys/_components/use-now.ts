"use client";

import { useEffect, useState } from "react";

const REFRESH_INTERVAL_MS = 60_000;

/**
 * The current time for text such as "5 min ago". It starts from the time the
 * server rendered the page, so the first client render prints exactly what the
 * server printed (no hydration mismatch), then follows the clock each minute.
 */
export const useNow = (renderedAtIso: string): Date => {
  const [now, setNow] = useState(() => new Date(renderedAtIso));

  useEffect(() => {
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), REFRESH_INTERVAL_MS);

    return () => clearInterval(timer);
  }, []);

  return now;
};
