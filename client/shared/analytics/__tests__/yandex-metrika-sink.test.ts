import { describe, expect, it, vi } from "vitest";
import { createYandexMetrikaSink } from "@/client/shared/analytics/sinks/yandex-metrika-sink";
import type { TrackedEvent } from "@/client/shared/analytics/types";
import type { YandexMetrikaFunction } from "@/client/shared/analytics/yandex-metrika-types";

const COUNTER_ID = 42;
const ORIGIN = "https://gipiti.ru";
const context = {
  flags: { isVoiceInputEnabled: true },
  buildId: null,
  viewport: null,
  utm: null,
  referrerHost: null,
  entryPath: null,
  experiments: {},
  sequence: 1,
};

const setup = () => {
  const ym = vi.fn();
  const sink = createYandexMetrikaSink({
    counterId: COUNTER_ID,
    getYm: () => ym,
    getOrigin: () => ORIGIN,
  });

  return { ym, sink };
};

describe("yandex metrika sink", () => {
  it("sends a goal named after the event with props and prefixed flags", () => {
    const { ym, sink } = setup();
    const event: TrackedEvent<"checkout_widget_opened"> = {
      id: "1",
      name: "checkout_widget_opened",
      props: { kind: "topup" },
      context,
      path: "/subscription",
      sessionId: null,
      occurredAt: 1,
    };

    sink.track(event);

    expect(ym).toHaveBeenCalledWith(
      COUNTER_ID,
      "reachGoal",
      "checkout_widget_opened",
      {
        kind: "topup",
        flag_isVoiceInputEnabled: true,
      }
    );
  });

  it("does not send a hit for the initial page", () => {
    const { ym, sink } = setup();

    sink.page?.({
      path: "/",
      referrerPath: null,
      isInitial: true,
      context,
      sessionId: null,
      occurredAt: 1,
    });

    expect(ym).not.toHaveBeenCalled();
  });

  it("sends a hit with the referer for a later page", () => {
    const { ym, sink } = setup();

    sink.page?.({
      path: "/models",
      referrerPath: "/",
      isInitial: false,
      context,
      sessionId: null,
      occurredAt: 1,
    });

    expect(ym).toHaveBeenCalledWith(COUNTER_ID, "hit", `${ORIGIN}/models`, {
      referer: `${ORIGIN}/`,
    });
  });

  it("sets the user id and user params on identify", () => {
    const { ym, sink } = setup();

    sink.identify?.({ userId: "u1", flags: { isApiKeysEnabled: false } });

    expect(ym).toHaveBeenNthCalledWith(1, COUNTER_ID, "setUserID", "u1");
    expect(ym).toHaveBeenNthCalledWith(2, COUNTER_ID, "userParams", {
      UserID: "u1",
      flag_isApiKeysEnabled: false,
    });
  });

  it("sets only flag params for an anonymous visitor with flags", () => {
    const { ym, sink } = setup();

    sink.identify?.({ userId: null, flags: { isApiKeysEnabled: true } });

    expect(ym).toHaveBeenCalledTimes(1);
    expect(ym).toHaveBeenCalledWith(COUNTER_ID, "userParams", {
      flag_isApiKeysEnabled: true,
    });
  });

  it("sends nothing for an anonymous visitor without flags", () => {
    const { ym, sink } = setup();

    sink.identify?.({ userId: null, flags: {} });

    expect(ym).not.toHaveBeenCalled();
  });

  it("is a no-op when the counter is not mounted", () => {
    const sink = createYandexMetrikaSink({
      counterId: COUNTER_ID,
      getYm: (): YandexMetrikaFunction | undefined => {
        // The counter is not mounted.
        return;
      },
      getOrigin: () => ORIGIN,
    });

    expect(() => {
      sink.track({
        id: "1",
        name: "signup_completed",
        props: {},
        context,
        path: null,
        sessionId: null,
        occurredAt: 1,
      });
      sink.page?.({
        path: "/a",
        referrerPath: "/",
        isInitial: false,
        context,
        sessionId: null,
        occurredAt: 1,
      });
      sink.identify?.({ userId: "u1", flags: {} });
    }).not.toThrow();
  });
});

describe("the Metrika sink and experiments", () => {
  it("makes no goal of page_engaged, which repeats within a view", () => {
    // Arrange
    const ym = vi.fn();
    const sink = createYandexMetrikaSink({
      counterId: 1,
      getYm: () => ym,
      getOrigin: () => "",
    });

    // Act
    sink.track({
      id: "1",
      name: "page_engaged",
      props: { viewId: "v", scrollPercent: 25, activeSeconds: 1 },
      context: {
        flags: {},
        buildId: null,
        viewport: null,
        utm: null,
        referrerHost: null,
        entryPath: null,
        experiments: {},
        sequence: 1,
      },
      path: "/",
      sessionId: null,
      occurredAt: 0,
    });

    // Assert
    expect(ym).not.toHaveBeenCalled();
  });

  it("sends the variant as visit and user params, and with each goal", () => {
    const ym = vi.fn();
    const sink = createYandexMetrikaSink({
      counterId: 1,
      getYm: () => ym,
      getOrigin: () => "",
    });

    sink.experiment?.("new_landing", "old");
    sink.track({
      id: "1",
      name: "signup_started",
      props: {},
      context: {
        flags: {},
        buildId: null,
        viewport: null,
        utm: null,
        referrerHost: null,
        entryPath: null,
        experiments: { new_landing: "old" },
        sequence: 1,
      },
      path: "/register",
      sessionId: null,
      occurredAt: 0,
    });

    const params = { experiment_new_landing: "old" };
    expect(ym.mock.calls).toEqual([
      [1, "params", params],
      [1, "userParams", params],
      [1, "reachGoal", "signup_started", params],
    ]);
  });
});
