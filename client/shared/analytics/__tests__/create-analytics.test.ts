import { describe, expect, it, vi } from "vitest";
import {
  type AnalyticsDeps,
  createAnalytics,
} from "@/client/shared/analytics/create-analytics";
import type {
  AnalyticsEnvironment,
  AnalyticsSink,
} from "@/client/shared/analytics/types";

const environment: AnalyticsEnvironment = {
  path: "/chat",
  buildId: "abc123",
  viewport: "desktop",
  utm: { source: "ads", medium: null, campaign: null },
  sessionId: "session-1",
  entryPath: "/",
  referrerHost: "ya.ru",
};

const createSink = (name: string): AnalyticsSink => ({
  name,
  track: vi.fn(),
  page: vi.fn(),
  identify: vi.fn(),
});

const setup = (sinks: AnalyticsSink[], extra: Partial<AnalyticsDeps> = {}) => {
  const reportSinkFailure = vi.fn();
  let counter = 0;
  const analytics = createAnalytics({
    sinks,
    readEnvironment: () => environment,
    createId: () => `id-${++counter}`,
    now: () => 1000,
    reportSinkFailure,
    ...extra,
  });

  return { analytics, reportSinkFailure };
};

describe("createAnalytics", () => {
  it("sends a tracked event with its context to every sink", () => {
    const sinks = [createSink("first"), createSink("second")];
    const { analytics } = setup(sinks);
    analytics.identify({ userId: "u1", flags: { isVoiceInputEnabled: true } });

    analytics.track("signup_cta_clicked", { placement: "hero" });

    for (const sink of sinks) {
      expect(sink.track).toHaveBeenCalledWith({
        id: "id-1",
        name: "signup_cta_clicked",
        props: { placement: "hero" },
        context: {
          flags: { isVoiceInputEnabled: true },
          buildId: "abc123",
          viewport: "desktop",
          utm: environment.utm,
          referrerHost: "ya.ru",
          entryPath: "/",
          experiments: {},
          sequence: expect.any(Number),
        },
        path: "/chat",
        sessionId: "session-1",
        occurredAt: 1000,
      });
    }
  });

  it("tracks an event without props as an empty object", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);

    analytics.track("signup_completed");

    expect(sink.track).toHaveBeenCalledWith(
      expect.objectContaining({ name: "signup_completed", props: {} })
    );
  });

  it("keeps calling other sinks when one throws and reports it once", () => {
    const failing: AnalyticsSink = {
      name: "failing",
      track: () => {
        throw new Error("boom");
      },
    };
    const healthy = createSink("healthy");
    const { analytics, reportSinkFailure } = setup([failing, healthy]);

    analytics.track("signup_completed");
    analytics.track("login_completed");

    expect(healthy.track).toHaveBeenCalledTimes(2);
    expect(reportSinkFailure).toHaveBeenCalledTimes(1);
    expect(reportSinkFailure).toHaveBeenCalledWith(
      "failing",
      expect.any(Error)
    );
  });

  it("does not throw when the failure reporter throws", () => {
    const failing: AnalyticsSink = {
      name: "failing",
      track: () => {
        throw new Error("boom");
      },
    };
    const analytics = createAnalytics({
      sinks: [failing],
      readEnvironment: () => environment,
      createId: () => "id",
      now: () => 1,
      reportSinkFailure: () => {
        throw new Error("reporter down");
      },
    });

    expect(() => analytics.track("signup_completed")).not.toThrow();
  });

  it("marks only the first page view as initial and passes the referrer", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);

    analytics.trackPageView("/");
    analytics.trackPageView("/models");

    expect(sink.page).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        path: "/",
        referrerPath: null,
        isInitial: true,
      })
    );
    expect(sink.page).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        path: "/models",
        referrerPath: "/",
        isInitial: false,
      })
    );
  });

  it("ignores a page view for the same path as the previous one", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);

    analytics.trackPageView("/chat");
    analytics.trackPageView("/chat");

    expect(sink.page).toHaveBeenCalledTimes(1);
  });

  it("ignores an identify equal to the previous one", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);

    analytics.identify({ userId: "u1", flags: { a: true } });
    analytics.identify({ userId: "u1", flags: { a: true } });
    analytics.identify({ userId: "u1", flags: { a: false } });

    expect(sink.identify).toHaveBeenCalledTimes(2);
  });
});

describe("createAnalytics: failures", () => {
  it.each(["page", "identify"] as const)(
    "a sink throwing in %s does not stop the others and is reported once",
    (method) => {
      const failing = {
        ...createSink("failing"),
        [method]: () => {
          throw new Error("boom");
        },
      };
      const healthy = createSink("healthy");
      const { analytics, reportSinkFailure } = setup([failing, healthy]);

      analytics.trackPageView("/a");
      analytics.trackPageView("/b");
      analytics.identify({ userId: "u1", flags: {} });
      analytics.identify({ userId: "u2", flags: {} });

      expect(healthy[method]).toHaveBeenCalledTimes(2);
      expect(reportSinkFailure).toHaveBeenCalledTimes(1);
    }
  );

  it("does not throw when readEnvironment throws", () => {
    const { analytics, reportSinkFailure } = setup([createSink("a")], {
      readEnvironment: () => {
        throw new Error("no window");
      },
    });

    expect(() => analytics.track("signup_completed")).not.toThrow();
    expect(() => analytics.trackPageView("/a")).not.toThrow();
    expect(reportSinkFailure).toHaveBeenCalledTimes(1);
  });
});

describe("createAnalytics: identify flags", () => {
  it("keeps the flags and calls no sink when flags are absent for the same user", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);
    analytics.identify({ userId: "u1", flags: { a: true } });

    analytics.identify({ userId: "u1" });
    analytics.track("signup_completed");

    expect(sink.identify).toHaveBeenCalledTimes(1);
    expect(sink.track).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ flags: { a: true } }),
      })
    );
  });

  it("resets the flags when flags are absent for a different user", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);
    analytics.identify({ userId: "u1", flags: { a: true } });

    analytics.identify({ userId: "u2" });

    expect(sink.identify).toHaveBeenLastCalledWith({ userId: "u2", flags: {} });
  });

  it("replaces the flags when flags are given", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);
    analytics.identify({ userId: "u1", flags: { a: true } });

    analytics.identify({ userId: "u1", flags: { a: false, b: true } });

    expect(sink.identify).toHaveBeenLastCalledWith({
      userId: "u1",
      flags: { a: false, b: true },
    });
  });

  it("applies flags that arrive after a userless identify", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink]);
    analytics.identify({ userId: null });

    analytics.identify({ userId: null, flags: { a: true } });

    expect(sink.identify).toHaveBeenCalledTimes(2);
    expect(sink.identify).toHaveBeenLastCalledWith({
      userId: null,
      flags: { a: true },
    });
  });
});

describe("createAnalytics: same page", () => {
  it("updates the previous path silently when the pages are the same", () => {
    const sink = createSink("only");
    const { analytics } = setup([sink], {
      isSamePage: (previousPath, path) =>
        previousPath === "/chat" && path.startsWith("/chat/"),
    });

    analytics.trackPageView("/chat");
    analytics.trackPageView("/chat/1");
    analytics.trackPageView("/models");

    expect(sink.page).toHaveBeenCalledTimes(2);
    expect(sink.page).toHaveBeenLastCalledWith(
      expect.objectContaining({ path: "/models", referrerPath: "/chat/1" })
    );
  });
});

describe("TrackArguments", () => {
  it("requires props only for events that have required props", () => {
    const { analytics } = setup([]);

    analytics.track("signup_completed");
    // @ts-expect-error message_sent needs its props
    analytics.track("message_sent");

    expect(true).toBe(true);
  });
});

describe("experiments and look-back events", () => {
  it("puts a variant into the context of every later event and tells the sinks once", () => {
    const sink = { ...createSink("first"), experiment: vi.fn() };
    const { analytics } = setup([sink]);

    analytics.setExperiment("new_landing", "new");
    analytics.setExperiment("new_landing", "new");
    analytics.track("signup_started");

    expect(sink.experiment.mock.calls).toEqual([["new_landing", "new"]]);
    expect(sink.track).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({
          experiments: { new_landing: "new" },
        }),
      })
    );
  });

  it("names the page that was left, without the invite code", () => {
    const sink = createSink("first");
    const readEnvironment = vi.fn(() => environment);
    const { analytics } = setup([sink], { readEnvironment });

    analytics.trackOnPath("/i/0123456789", "page_engaged", {
      viewId: "view-1",
      scrollPercent: 50,
      activeSeconds: 3,
    });

    expect(readEnvironment).toHaveBeenCalledWith({ isLookBack: true });
    expect(sink.track).toHaveBeenCalledWith(
      expect.objectContaining({ path: "/i", sessionId: "session-1" })
    );
  });
});

describe("restored views, prerendering and order", () => {
  it("reports the same path again when the page is restored", () => {
    // Arrange
    const sink = createSink("first");
    const { analytics } = setup([sink]);
    analytics.trackPageView("/", { viewId: "view-1" });

    // Act
    analytics.trackPageView("/", { viewId: "view-2", isRestored: true });

    // Assert
    expect(sink.page).toHaveBeenCalledTimes(2);
    expect(sink.page).toHaveBeenLastCalledWith(
      expect.objectContaining({
        path: "/",
        viewId: "view-2",
        referrerPath: null,
        isInitial: false,
      })
    );
  });

  it("sends nothing until the page is activated", () => {
    // Arrange
    const sink = { ...createSink("first"), experiment: vi.fn() };
    const waiting: (() => void)[] = [];
    const { analytics } = setup([sink], {
      whenActivated: (task) => {
        waiting.push(task);
      },
    });
    analytics.setExperiment("new_landing", "new");
    analytics.trackPageView("/");
    analytics.track("signup_started");
    analytics.identify({ userId: "u1" });
    expect(sink.track).not.toHaveBeenCalled();
    expect(sink.page).not.toHaveBeenCalled();
    expect(sink.experiment).not.toHaveBeenCalled();
    expect(sink.identify).not.toHaveBeenCalled();

    // Act
    for (const task of waiting) {
      task();
    }

    // Assert
    expect(sink.page).toHaveBeenCalledOnce();
    expect(sink.track).toHaveBeenCalledOnce();
    expect(sink.identify).toHaveBeenCalledOnce();
  });

  it("numbers every record in order", () => {
    // Arrange
    const sink = createSink("first");
    const { analytics } = setup([sink]);

    // Act
    analytics.trackPageView("/");
    analytics.track("signup_started");

    // Assert
    expect(vi.mocked(sink.page as () => void).mock.calls[0]).toEqual([
      expect.objectContaining({
        context: expect.objectContaining({ sequence: 1 }),
      }),
    ]);
    expect(sink.track).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({ sequence: 2 }),
      })
    );
  });
});
