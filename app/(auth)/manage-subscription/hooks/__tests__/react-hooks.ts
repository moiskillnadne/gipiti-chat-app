import { reactHooks as base } from "@/app/(auth)/_components/external/__tests__/hook-harness";

/**
 * The hook harness of the sign-in specs, plus what the payment hooks need:
 * `useCallback` that honours its dependencies and `useReducer`.
 */
export const reactHooks = {
  ...base,
  useCallback: <Callback>(
    callback: Callback,
    deps: readonly unknown[]
  ): Callback => {
    const memo = base.useRef<{
      callback: Callback;
      deps: readonly unknown[];
    } | null>(null);
    const isStale =
      memo.current === null ||
      deps.some((value, index) => !Object.is(value, memo.current?.deps[index]));
    if (isStale) {
      memo.current = { callback, deps };
    }

    return (memo.current as { callback: Callback }).callback;
  },
  useReducer: <State, Action>(
    reducer: (state: State, action: Action) => State,
    initial: State
  ): [State, (action: Action) => void] => {
    const latest = base.useRef(initial);
    const [, setState] = base.useState(initial);

    return [
      latest.current,
      (action: Action): void => {
        latest.current = reducer(latest.current, action);
        setState(latest.current);
      },
    ];
  },
};
