import { createDebugSink } from "./sinks/debug-sink";
import { createBrowserFirstPartySink } from "./sinks/first-party-sink";
import { createYandexMetrikaSink } from "./sinks/yandex-metrika-sink";
import type { AnalyticsSink } from "./types";
import { YANDEX_METRIKA_COUNTER_ID } from "./yandex-metrika-config";

/**
 * The active analytics sinks. This is the one file to edit to add, remove or
 * replace a tool: call sites only use `track()`.
 */
export const analyticsSinks: readonly AnalyticsSink[] = [
  createYandexMetrikaSink({
    counterId: YANDEX_METRIKA_COUNTER_ID,
    getYm: () => (typeof window === "undefined" ? undefined : window.ym),
    getOrigin: () =>
      typeof window === "undefined" ? "" : window.location.origin,
  }),
  createBrowserFirstPartySink(),
  createDebugSink(),
];
