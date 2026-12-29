import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createFirstPartySink,
  isJournalEnabled,
  sendToJournal,
} from "@/client/shared/analytics/sinks/first-party-sink";
import type {
  AnalyticsContext,
  TrackedEvent,
} from "@/client/shared/analytics/types";

const context: AnalyticsContext = {
  flags: {},
  buildId: null,
  viewport: null,
  utm: null,
  referrerHost: null,
  entryPath: "/",
  experiments: {},
  sequence: 1,
};

const event = (id: string, props: object = {}): TrackedEvent =>
  ({
    id,
    name: "signup_started",
    props,
    context,
    path: "/register",
    sessionId: "session-1",
    occurredAt: 500,
  }) as TrackedEvent;

type Lifecycle = Parameters<
  Parameters<typeof createFirstPartySink>[0]["subscribe"]
>[0];

const setup = ({ isEnabled = true, isHidden = false } = {}) => {
  const send = vi.fn<(body: string) => void>();
  let lifecycle: Lifecycle | null = null;
  const sink = createFirstPartySink({
    send,
    isEnabled: () => isEnabled,
    isDocumentHidden: () => isHidden,
    subscribe: (handlers) => {
      lifecycle = handlers;
    },
    createId: () => "view-1",
    now: () => 1000,
  });
  const batches = () =>
    send.mock.calls.map(([body]) => JSON.parse(body) as { events: unknown[] });

  return {
    sink,
    send,
    batches,
    lifecycle: lifecycle as unknown as Lifecycle,
  };
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the first-party sink", () => {
  it("sends buffered events together after a second", () => {
    const { sink, send, batches } = setup();

    sink.track(event("a"));
    sink.track(event("b"));
    vi.advanceTimersByTime(999);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(batches()).toEqual([
      {
        sentAt: 1000,
        events: [
          expect.objectContaining({ id: "a", sessionId: "session-1" }),
          expect.objectContaining({ id: "b" }),
        ],
      },
    ]);
  });

  it("sends at ten events without waiting", () => {
    const { sink, batches } = setup();

    for (let index = 0; index < 10; index++) {
      sink.track(event(`e${index}`));
    }

    expect(batches()).toHaveLength(1);
    expect(batches()[0].events).toHaveLength(10);
  });

  it("stores a page view as page_viewed", () => {
    const { sink, batches } = setup();

    sink.page?.({
      path: "/models",
      referrerPath: "/",
      isInitial: false,
      context,
      sessionId: "session-1",
      occurredAt: 700,
    });
    vi.advanceTimersByTime(1000);

    expect(batches()[0].events).toEqual([
      {
        id: "view-1",
        name: "page_viewed",
        props: {},
        context,
        path: "/models",
        sessionId: "session-1",
        occurredAt: 700,
      },
    ]);
  });

  it("flushes on page hide, and at once for what is tracked after it", () => {
    const { sink, batches, lifecycle } = setup();
    sink.track(event("a"));

    lifecycle.onPageHide();
    sink.track(event("b"));

    expect(batches()).toHaveLength(2);
  });

  it("buffers again once the page is shown", () => {
    const { sink, send, lifecycle } = setup();
    lifecycle.onPageHide();
    lifecycle.onPageShow();

    sink.track(event("a"));

    expect(send).not.toHaveBeenCalled();
  });

  it("flushes when the document becomes hidden", () => {
    const { sink, batches, lifecycle } = setup();
    sink.track(event("a"));

    lifecycle.onDocumentHidden();

    expect(batches()).toHaveLength(1);
  });

  it("splits a batch over 16 KB and drops an event that can never fit", () => {
    const { sink, batches } = setup();
    const big = "x".repeat(6000);

    sink.track(event("a", { big }));
    sink.track(event("b", { big }));
    sink.track(event("c", { big }));
    sink.track(event("d", { big: "x".repeat(20_000) }));
    vi.advanceTimersByTime(1000);

    expect(batches().map((batch) => batch.events.length)).toEqual([2, 1]);
  });

  it("sends at once what is tracked after the document became hidden", () => {
    // Arrange: the sink's own `hidden` handler has already run.
    const { sink, batches, lifecycle } = setup({ isHidden: true });
    lifecycle.onDocumentHidden();

    // Act
    sink.track(event("engaged"));

    // Assert
    expect(batches()).toHaveLength(1);
  });

  it("puts the view id on page_viewed", () => {
    // Arrange
    const { sink, batches } = setup();

    // Act
    sink.page?.({
      path: "/",
      referrerPath: null,
      isInitial: true,
      context,
      sessionId: null,
      viewId: "view-9",
      occurredAt: 0,
    });
    vi.advanceTimersByTime(1000);

    // Assert
    expect(batches()[0].events[0]).toMatchObject({
      props: { viewId: "view-9" },
    });
  });

  it("does nothing when disabled", () => {
    const { sink, send } = setup({ isEnabled: false });

    sink.track(event("a"));
    vi.advanceTimersByTime(5000);

    expect(send).not.toHaveBeenCalled();
  });

  it("never throws when sending fails", () => {
    const { sink, send } = setup();
    send.mockImplementation(() => {
      throw new Error("offline");
    });

    sink.track(event("a"));

    expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
  });
});

describe("isJournalEnabled", () => {
  it.each([
    ["a person", { webdriver: false }, {}, true],
    ["an automated browser", { webdriver: true }, {}, false],
    [
      "a test with the hook",
      { webdriver: true },
      { __gipitiAnalytics: [] },
      true,
    ],
  ])("answers for %s", (_label, navigatorStub, windowStub, expected) => {
    vi.stubGlobal("navigator", navigatorStub);
    vi.stubGlobal("window", windowStub);

    expect(isJournalEnabled()).toBe(expected);
  });
});

describe("sendToJournal", () => {
  it("uses sendBeacon when it accepts the batch", () => {
    const sendBeacon = vi.fn().mockReturnValue(true);
    const fetchMock = vi.fn();
    vi.stubGlobal("navigator", { sendBeacon });
    vi.stubGlobal("fetch", fetchMock);

    sendToJournal("{}");

    expect(sendBeacon).toHaveBeenCalledWith(
      "/api/v1/journal",
      expect.any(Blob)
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to a keepalive fetch when the beacon is refused", () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
    vi.stubGlobal("navigator", { sendBeacon: () => false });
    vi.stubGlobal("fetch", fetchMock);

    sendToJournal("{}");

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/journal",
      expect.objectContaining({ method: "POST", keepalive: true, body: "{}" })
    );
  });
});
