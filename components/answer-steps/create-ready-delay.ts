/**
 * The mark of a stopped answer is throttled with the messages and may come just
 * after the status: «Ответ готов», seen or heard, waits this long for it.
 */
export const READY_DELAY_MS = 300;

export type ReadyDelay<Value> = {
  /** «Ready» is passed on after the delay, anything else at once. */
  push: (value: Value, isReady: boolean) => void;
  dispose: () => void;
};

export const createReadyDelay = <Value>(
  onShow: (value: Value) => void
): ReadyDelay<Value> => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return {
    push: (value, isReady) => {
      clearTimeout(timer);
      if (!isReady) {
        onShow(value);
        return;
      }
      timer = setTimeout(() => onShow(value), READY_DELAY_MS);
    },
    dispose: () => clearTimeout(timer),
  };
};
