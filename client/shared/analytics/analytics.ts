import { clientLog } from "@/lib/client-logger";
import { readBrowserEnvironment } from "./browser-environment";
import { createAnalytics } from "./create-analytics";
import { isSamePage } from "./page-identity";
import { analyticsSinks } from "./sinks";

const analytics = createAnalytics({
  sinks: analyticsSinks,
  isSamePage,
  readEnvironment: readBrowserEnvironment,
  createId: () => crypto.randomUUID(),
  now: () => Date.now(),
  reportSinkFailure: (sink, error) => {
    clientLog.error("Analytics sink failed", { sink, error: String(error) });
  },
});

export const { track, trackOnPath, trackPageView, setExperiment, identify } =
  analytics;
