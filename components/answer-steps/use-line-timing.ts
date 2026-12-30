"use client";

import { useEffect, useRef, useState } from "react";

import { createPacer, type Pacer, type ShownValue } from "./create-pacer";
import { createReadyDelay } from "./create-ready-delay";
import {
  createStillnessWatch,
  type StillnessWatch,
} from "./create-stillness-watch";
import type { LineView } from "./get-line-view";

const getViewKey = (view: LineView): string => view.key;

/**
 * Whether `newsKey` has stayed the latest news for `delayMs`. The answer is
 * about that very news: it is false in the first render after other news.
 */
export const useIsStill = (
  newsKey: string,
  isWatched: boolean,
  delayMs: number,
  since: number | null = null
): boolean => {
  // A line that takes over from another may be still from its first frame.
  const [stillKey, setStillKey] = useState(() =>
    since !== null && Date.now() - since >= delayMs ? newsKey : null
  );
  const watchRef = useRef<StillnessWatch | null>(null);
  // Counts for the first stretch of watching only: a later one begins now.
  const sinceRef = useRef(since);

  useEffect(() => {
    if (!isWatched) {
      watchRef.current = null;
      sinceRef.current = null;
      setStillKey(null);
      return;
    }
    watchRef.current ??= createStillnessWatch({
      delayMs,
      onStill: setStillKey,
      since: sinceRef.current,
    });
    const watch = watchRef.current;
    watch.watch(newsKey);
    return () => watch.dispose();
  }, [newsKey, isWatched, delayMs]);

  return isWatched && stillKey === newsKey;
};

/** `value`, but `ready` only once nothing has taken it back for a moment. */
export const useDelayedReady = <Value>(value: Value, ready: Value): Value => {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const delay = createReadyDelay<Value>((next) => setShown(() => next));
    delay.push(value, value === ready);
    return () => delay.dispose();
  }, [value, ready]);

  // Only «ready» waits, so nothing else is a frame late.
  return value === ready ? shown : value;
};

/**
 * `target`, held back until the text before it has had its time. It must keep
 * its identity between renders that change nothing.
 */
export const usePacedView = (
  target: LineView | null,
  initial: ShownValue<LineView> | null
): LineView | null => {
  const [shown, setShown] = useState(initial?.value ?? target);
  const pacerRef = useRef<Pacer<LineView> | null>(null);
  const initialRef = useRef(
    initial ?? (target && { value: target, since: Date.now() })
  );

  useEffect(() => {
    pacerRef.current ??= createPacer({
      getKey: getViewKey,
      onShow: setShown,
      initial: initialRef.current,
    });
    pacerRef.current.push(target);
  }, [target]);

  useEffect(() => () => pacerRef.current?.dispose(), []);

  // Nothing to hold back: the newest data is shown without a frame of delay.
  if (!(target && shown) || target.key === shown.key) {
    return target;
  }
  return shown;
};
