/** Each text of the line stays at least this long. */
export const MIN_TEXT_MS = 900;

export type ShownValue<Value> = {
  value: Value;
  /** When it appeared, in `Date.now()` time. */
  since: number;
};

export type Pacer<Value> = {
  /** The value to show now or as soon as the shown one has had its time. */
  push: (value: Value | null) => void;
  dispose: () => void;
};

type PacerOptions<Value> = {
  getKey: (value: Value) => string;
  onShow: (value: Value | null) => void;
  /** What is already on screen. */
  initial?: ShownValue<Value> | null;
};

/**
 * Lets each value stay for `MIN_TEXT_MS`. Values that come meanwhile replace
 * each other, so only the latest is shown. A value with the shown key, and
 * nothing at all (`null`), are passed on at once.
 */
export const createPacer = <Value>({
  getKey,
  onShow,
  initial = null,
}: PacerOptions<Value>): Pacer<Value> => {
  let shown = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (value: Value | null, since = Date.now()): void => {
    shown = value === null ? null : { value, since };
    onShow(value);
  };

  return {
    push: (value) => {
      clearTimeout(timer);
      if (value === null || shown === null) {
        show(value);
        return;
      }
      if (getKey(value) === getKey(shown.value)) {
        show(value, shown.since);
        return;
      }
      const wait = shown.since + MIN_TEXT_MS - Date.now();
      if (wait <= 0) {
        show(value);
        return;
      }
      timer = setTimeout(() => show(value), wait);
    },
    dispose: () => clearTimeout(timer),
  };
};
