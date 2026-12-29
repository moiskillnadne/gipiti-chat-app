import { clientLog } from "@/lib/client-logger";
import { readBrowserEnvironment } from "./browser-environment";
import { createAnalytics } from "./create-analytics";
import { isSamePage } from "./page-identity";
import { whenPageActivated } from "./prerender";
import { createSequence } from "./sequence";
import { analyticsSinks } from "./sinks";

const analytics = createAnalytics({
  sinks: analyticsSinks,
  isSamePage,
  whenActivated: whenPageActivated,
  nextSequence: createSequence(() => window.sessionStorage),
  readEnvironment: readBrowserEnvironment,
  createId: () => crypto.randomUUID(),
  now: () => Date.now(),
  reportSinkFailure: (sink, error) => {
    clientLog.error("Analytics sink failed", { sink, error: String(error) });
  },
});

export const { track, trackOnPath, trackPageView, setExperiment, identify } =
  analytics;
