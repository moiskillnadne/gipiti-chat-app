import type {
  AnalyticsEventName,
  AnalyticsEventProps,
} from "@/core/analytics/events";
import type { AnalyticsFlags } from "@/core/analytics/flags";

export type AnalyticsUtm = {
  source: string | null;
  medium: string | null;
  campaign: string | null;
};

export type AnalyticsContext = {
  flags: AnalyticsFlags;
  buildId: string | null;
  viewport: "mobile" | "desktop" | null;
  utm: AnalyticsUtm | null;
};

export type TrackedEvent<Name extends AnalyticsEventName = AnalyticsEventName> =
  {
    id: string;
    name: Name;
    props: AnalyticsEventProps<Name>;
    context: AnalyticsContext;
    path: string | null;
    occurredAt: number;
  };

export type PageView = {
  path: string;
  referrerPath: string | null;
  isInitial: boolean;
  context: AnalyticsContext;
  occurredAt: number;
};

/** What a caller of `identify` gives; absent flags keep the current ones. */
export type AnalyticsIdentityInput = {
  userId: string | null;
  flags?: AnalyticsFlags;
};

/** What a sink receives: the resolved identity, flags always present. */
export type AnalyticsIdentity = {
  userId: string | null;
  flags: AnalyticsFlags;
};

export type AnalyticsSink = {
  readonly name: string;
  readonly track: (event: TrackedEvent) => void;
  readonly page?: (view: PageView) => void;
  readonly identify?: (identity: AnalyticsIdentity) => void;
};

export type AnalyticsEnvironment = {
  path: string | null;
  buildId: string | null;
  viewport: AnalyticsContext["viewport"];
  utm: AnalyticsUtm | null;
};
