import { useCallback, useEffect, useState } from "react";

const TICK_MS = 500;

/**
 * Seconds left until the next letter may be asked for. Counted from a moment in
 * time, so a tab left in the background does not fall behind.
 */
export const useCountdown = (
  initialSeconds: number
): [number, (seconds: number) => void] => {
  const [seconds, setSeconds] = useState(initialSeconds);
  const [endsAt, setEndsAt] = useState<number | null>(null);

  const restart = useCallback((next: number): void => {
    setSeconds(next);
    setEndsAt(Date.now() + next * 1000);
  }, []);

  useEffect(() => {
    restart(initialSeconds);
  }, [initialSeconds, restart]);

  useEffect(() => {
    if (endsAt === null) {
      return;
    }
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setSeconds(left);
      if (left === 0) {
        clearInterval(timer);
      }
    }, TICK_MS);

    return () => clearInterval(timer);
  }, [endsAt]);

  return [seconds, restart];
};
