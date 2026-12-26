export type DelayedCall = {
  /** Runs the call after the delay; asked again, the wait starts over. */
  schedule: () => void;
  cancel: () => void;
};

export const createDelayedCall = (
  call: () => void,
  delayMs: number
): DelayedCall => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = (): void => clearTimeout(timer);

  return {
    schedule: (): void => {
      cancel();
      timer = setTimeout(call, delayMs);
    },
    cancel,
  };
};
