import type { AnalyticsSink } from "../types";

const getLog = (): unknown[] | null =>
  typeof window !== "undefined" && Array.isArray(window.__gipitiAnalytics)
    ? window.__gipitiAnalytics
    : null;

/** Records everything in `window.__gipitiAnalytics` when a test created it. */
export const createDebugSink = (): AnalyticsSink => ({
  name: "debug",
  track: (event) => {
    getLog()?.push({ type: "track", ...event });
  },
  page: (view) => {
    getLog()?.push({ type: "page", ...view });
  },
  identify: (identity) => {
    getLog()?.push({ type: "identify", ...identity });
  },
  experiment: (name, variant) => {
    getLog()?.push({ type: "experiment", name, variant });
  },
});
