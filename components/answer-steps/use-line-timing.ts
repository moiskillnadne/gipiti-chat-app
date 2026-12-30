"use client";

import { useEffect, useRef, useState } from "react";

import { createPacer, type Pacer, type ShownValue } from "./create-pacer";
import {
  createQuietWatch,
  type QuietWatch,
  STILL_THINKING_MS,
} from "./create-quiet-watch";
import type { LineView } from "./get-line-state";

const getViewKey = (view: LineView): string => view.key;

/** Whether nothing new has come for a while. */
export const useIsQuiet = (
  newsKey: string,
  isWorking: boolean,
  since: number | null
): boolean => {
  // A line that takes over from another may be quiet from its first frame.
  const [isQuiet, setIsQuiet] = useState(
    () => since !== null && Date.now() - since >= STILL_THINKING_MS
  );
  const watchRef = useRef<QuietWatch | null>(null);
  // Counts for the first stretch of work only: a later one begins now.
  const sinceRef = useRef(since);

  useEffect(() => {
    if (!isWorking) {
      watchRef.current = null;
      sinceRef.current = null;
      setIsQuiet(false);
      return;
    }
    watchRef.current ??= createQuietWatch({
      onChange: setIsQuiet,
      since: sinceRef.current,
    });
    const watch = watchRef.current;
    watch.watch(newsKey);
    return () => watch.dispose();
  }, [newsKey, isWorking]);

  return isWorking && isQuiet;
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
