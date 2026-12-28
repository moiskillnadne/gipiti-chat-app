import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * A function that keeps one identity for the life of the component and calls
 * whatever `callback` was given in the last committed render. For handlers
 * passed to memoised children: they neither re-render because the handler was
 * rebuilt nor keep calling an old one. Not for use during render.
 */
export const useStableCallback = <Args extends unknown[], Result>(
  callback: (...args: Args) => Result
): ((...args: Args) => Result) => {
  const callbackRef = useRef(callback);

  useLayoutEffect(() => {
    callbackRef.current = callback;
  });

  return useCallback((...args: Args) => callbackRef.current(...args), []);
};
