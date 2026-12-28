import type {
  AnalyticsEventName,
  AnalyticsEventProps,
} from "@/core/analytics/events";
import type { AnalyticsFlags } from "@/core/analytics/flags";
import { maskInviteCode } from "./mask-invite-code";
import type {
  AnalyticsContext,
  AnalyticsEnvironment,
  AnalyticsIdentity,
  AnalyticsIdentityInput,
  AnalyticsSink,
  TrackedEvent,
} from "./types";

export type AnalyticsDeps = {
  sinks: readonly AnalyticsSink[];
  readEnvironment: () => AnalyticsEnvironment;
  createId: () => string;
  now: () => number;
  reportSinkFailure: (sinkName: string, error: unknown) => void;
  /** True when a path change is the same page (it only got its final URL). */
  isSamePage?: (previousPath: string, path: string) => boolean;
};

/** An event with no required props can be tracked as `track("name")`. */
export type TrackArguments<Name extends AnalyticsEventName> =
  // biome-ignore lint/complexity/noBannedTypes: `{}` tests "no required keys"
  {} extends AnalyticsEventProps<Name>
    ? [props?: AnalyticsEventProps<Name>]
    : [props: AnalyticsEventProps<Name>];

export type Analytics = {
  track: <Name extends AnalyticsEventName>(
    name: Name,
    ...args: TrackArguments<Name>
  ) => void;
  trackPageView: (path: string) => void;
  identify: (identity: AnalyticsIdentityInput) => void;
};

const areFlagsEqual = (
  first: AnalyticsFlags,
  second: AnalyticsFlags
): boolean => {
  const firstKeys = Object.keys(first);

  return (
    firstKeys.length === Object.keys(second).length &&
    firstKeys.every((key) => first[key] === second[key])
  );
};

export const createAnalytics = (deps: AnalyticsDeps): Analytics => {
  const { sinks, readEnvironment, createId, now, reportSinkFailure } = deps;
  const { isSamePage } = deps;
  const reportedSinks = new Set<string>();
  let flags: AnalyticsFlags = {};
  let lastIdentity: AnalyticsIdentity | null = null;
  let previousPath: string | null = null;
  let hasReportedPageView = false;

  const reportOnce = (sinkName: string, error: unknown): void => {
    if (reportedSinks.has(sinkName)) {
      return;
    }
    reportedSinks.add(sinkName);
    try {
      reportSinkFailure(sinkName, error);
    } catch {
      // Reporting must never break the caller.
    }
  };

  const callSinks = (call: (sink: AnalyticsSink) => void): void => {
    for (const sink of sinks) {
      try {
        call(sink);
      } catch (error) {
        reportOnce(sink.name, error);
      }
    }
  };

  const buildContext = (
    environment: AnalyticsEnvironment
  ): AnalyticsContext => ({
    flags,
    buildId: environment.buildId,
    viewport: environment.viewport,
    utm: environment.utm,
  });

  const track: Analytics["track"] = (name, ...args) => {
    try {
      const environment = readEnvironment();
      const event = {
        id: createId(),
        name,
        props: args[0] ?? {},
        context: buildContext(environment),
        path: environment.path,
        occurredAt: now(),
      } as TrackedEvent;
      callSinks((sink) => sink.track(event));
    } catch (error) {
      reportOnce("analytics", error);
    }
  };

  const trackPageView = (rawPath: string): void => {
    const path = maskInviteCode(rawPath);
    if (path === previousPath) {
      return;
    }
    try {
      if (previousPath !== null && isSamePage?.(previousPath, path)) {
        previousPath = path;
        return;
      }
      const view = {
        path,
        referrerPath: previousPath,
        isInitial: !hasReportedPageView,
        context: buildContext(readEnvironment()),
        occurredAt: now(),
      };
      previousPath = path;
      hasReportedPageView = true;
      callSinks((sink) => sink.page?.(view));
    } catch (error) {
      reportOnce("analytics", error);
    }
  };

  const identify = (input: AnalyticsIdentityInput): void => {
    const isSameUser =
      lastIdentity !== null && lastIdentity.userId === input.userId;
    // One user's flags must never carry over to another user in the same tab.
    const nextFlags = input.flags ?? (isSameUser ? flags : {});
    if (isSameUser && areFlagsEqual(flags, nextFlags)) {
      return;
    }
    const identity: AnalyticsIdentity = {
      userId: input.userId,
      flags: nextFlags,
    };
    lastIdentity = identity;
    flags = nextFlags;
    callSinks((sink) => sink.identify?.(identity));
  };

  return { track, trackPageView, identify };
};
