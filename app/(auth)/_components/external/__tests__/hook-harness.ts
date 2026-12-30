/**
 * Runs a hook without a DOM: state and refs live in slots, effects run after
 * each render when their dependencies changed. A spec replaces React's hooks
 * with `reactHooks` through `vi.mock("react", …)`.
 */
type Cleanup = (() => void) | undefined;
type Effect = () => Cleanup;

type Slot = {
  value?: unknown;
  deps?: readonly unknown[];
  cleanup?: Cleanup;
};

let slots: Slot[] = [];
let cursor = 0;
let pending: (() => void)[] = [];
let renderAgain: () => void = () => {
  throw new Error("No hook is rendered");
};

const nextSlot = (): Slot => {
  const slot = slots[cursor] ?? {};
  slots[cursor] = slot;
  cursor += 1;
  return slot;
};

const hasChanged = (slot: Slot, deps?: readonly unknown[]): boolean =>
  !(slot.deps && deps) ||
  deps.some((value, index) => !Object.is(value, slot.deps?.[index]));

export const reactHooks = {
  useState: <Value>(initial: Value | (() => Value)) => {
    const slot = nextSlot();
    if (!("value" in slot)) {
      slot.value =
        typeof initial === "function" ? (initial as () => Value)() : initial;
    }
    const set = (next: Value): void => {
      if (!Object.is(slot.value, next)) {
        slot.value = next;
        renderAgain();
      }
    };

    return [slot.value as Value, set] as const;
  },
  useRef: <Value>(initial: Value): { current: Value } => {
    const slot = nextSlot();
    slot.value ??= { current: initial };

    return slot.value as { current: Value };
  },
  useCallback: <Callback>(callback: Callback): Callback => {
    const slot = nextSlot();
    slot.value ??= callback;

    return slot.value as Callback;
  },
  useEffect: (effect: Effect, deps?: readonly unknown[]): void => {
    const slot = nextSlot();
    if (hasChanged(slot, deps)) {
      slot.deps = deps;
      pending.push(() => {
        slot.cleanup?.();
        slot.cleanup = effect();
      });
    }
  },
};

/** The hook's latest answer is in `result.current`. */
export const renderHook = <Result>(hook: () => Result) => {
  slots = [];
  const result = {} as { current: Result };
  let isRendering = false;
  let isStale = false;
  const render = (): void => {
    if (isRendering) {
      isStale = true;
      return;
    }
    isRendering = true;
    do {
      isStale = false;
      cursor = 0;
      pending = [];
      result.current = hook();
      for (const run of pending) {
        run();
      }
    } while (isStale);
    isRendering = false;
  };
  renderAgain = render;
  render();

  return {
    result,
    unmount: (): void => {
      for (const slot of slots) {
        slot.cleanup?.();
      }
    },
  };
};
