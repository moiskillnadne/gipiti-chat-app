import type {
  AnalyticsEventName,
  AnalyticsEventProps,
} from "@/core/analytics/events";
import type { AnalyticsFlags } from "@/core/analytics/flags";
import { maskInviteCode } from "./mask-invite-code";
import type {
  AnalyticsContext,
  AnalyticsEnvironment,
  AnalyticsExperiments,
  AnalyticsIdentity,
  AnalyticsIdentityInput,
  AnalyticsSink,
  ReadEnvironmentOptions,
  TrackedEvent,
} from "./types";

export type AnalyticsDeps = {
  sinks: readonly AnalyticsSink[];
  readEnvironment: (options?: ReadEnvironmentOptions) => AnalyticsEnvironment;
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
  /** `track` for a page that is no longer the current one. */
  trackOnPath: <Name extends AnalyticsEventName>(
    path: string,
    name: Name,
    ...args: TrackArguments<Name>
  ) => void;
  trackPageView: (path: string) => void;
  /** Adds the variant to the context of every later event of this tab. */
  setExperiment: (name: string, variant: string) => void;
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
  let experiments: AnalyticsExperiments = {};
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
    referrerHost: environment.referrerHost,
    entryPath: environment.entryPath,
    experiments,
  });

  const emit = <Name extends AnalyticsEventName>(
    name: Name,
    props: AnalyticsEventProps<Name> | undefined,
    lookBackPath?: string
  ): void => {
    try {
      const environment = readEnvironment(
        lookBackPath === undefined ? undefined : { isLookBack: true }
      );
      const event = {
        id: createId(),
        name,
        props: props ?? {},
        context: buildContext(environment),
        path:
          lookBackPath === undefined
            ? environment.path
            : maskInviteCode(lookBackPath),
        sessionId: environment.sessionId,
        occurredAt: now(),
      } as TrackedEvent;
      callSinks((sink) => sink.track(event));
    } catch (error) {
      reportOnce("analytics", error);
    }
  };

  const track: Analytics["track"] = (name, ...args) => {
    emit(name, args[0]);
  };

  const trackOnPath: Analytics["trackOnPath"] = (path, name, ...args) => {
    emit(name, args[0], path);
  };

  const setExperiment = (name: string, variant: string): void => {
    if (experiments[name] === variant) {
      return;
    }
    experiments = { ...experiments, [name]: variant };
    callSinks((sink) => sink.experiment?.(name, variant));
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
      const environment = readEnvironment();
      const view = {
        path,
        referrerPath: previousPath,
        isInitial: !hasReportedPageView,
        context: buildContext(environment),
        sessionId: environment.sessionId,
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

  return { track, trackOnPath, trackPageView, setExperiment, identify };
};
