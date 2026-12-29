import { trackOnPath } from "@/client/shared/analytics/analytics";

export type SpeedMetric = { name: string; value: number };

const CLS_DECIMALS = 4;

type SpeedReport = {
  record: (metric: SpeedMetric) => void;
  /** Sends what is known, once per page view; nothing before the LCP is. */
  send: () => void;
  /** A page restored from the back/forward cache is a new view. */
  reset: () => void;
};

/**
 * Collects the web vitals of one view of a public page. `getPath` names the
 * page that was loaded: the vitals are the document's.
 */
export const createSpeedReport = (getPath: () => string): SpeedReport => {
  let values = new Map<string, number>();
  let isSent = false;

  return {
    record: ({ name, value }) => {
      values.set(name, value);
    },
    send: () => {
      const lcp = values.get("LCP");
      if (isSent || lcp === undefined) {
        return;
      }
      isSent = true;
      const inp = values.get("INP");
      const cls = values.get("CLS");
      // By path: the visitor may already be on the next page.
      trackOnPath(getPath(), "page_speed_measured", {
        lcpMs: Math.round(lcp),
        ...(inp === undefined ? {} : { inpMs: Math.round(inp) }),
        ...(cls === undefined
          ? {}
          : { cls: Number(cls.toFixed(CLS_DECIMALS)) }),
      });
    },
    reset: () => {
      values = new Map();
      isSent = false;
    },
  };
};
