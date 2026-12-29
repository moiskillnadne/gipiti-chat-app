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
  /** Host of the outside page that led to the session; never a full URL. */
  referrerHost: string | null;
  /** The first path of the session. */
  entryPath: string | null;
  /** The A/B variants of this tab, experiment name to variant. */
  experiments: AnalyticsExperiments;
  /** Grows with every record of the tab: orders records of one instant. */
  sequence: number;
};

export type AnalyticsExperiments = Readonly<Record<string, string>>;

export type TrackedEvent<Name extends AnalyticsEventName = AnalyticsEventName> =
  {
    id: string;
    name: Name;
    props: AnalyticsEventProps<Name>;
    context: AnalyticsContext;
    path: string | null;
    sessionId: string | null;
    occurredAt: number;
  };

export type PageView = {
  path: string;
  referrerPath: string | null;
  isInitial: boolean;
  context: AnalyticsContext;
  sessionId: string | null;
  /** Joins the view to its `page_engaged` events. */
  viewId?: string;
  occurredAt: number;
};

export type PageViewOptions = {
  viewId?: string;
  /** Back from the back/forward cache: a new view of the same path. */
  isRestored?: boolean;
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
  readonly experiment?: (name: string, variant: string) => void;
};

export type AnalyticsEnvironment = {
  path: string | null;
  buildId: string | null;
  viewport: AnalyticsContext["viewport"];
  utm: AnalyticsUtm | null;
  sessionId: string | null;
  entryPath: string | null;
  referrerHost: string | null;
};

export type ReadEnvironmentOptions = {
  /** For an event about a page already left: it must not renew the session. */
  isLookBack?: boolean;
};
