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
        occurredAt: 1,
      });
      sink.page?.({
        path: "/a",
        referrerPath: "/",
        isInitial: false,
        context,
        occurredAt: 1,
      });
      sink.identify?.({ userId: "u1", flags: {} });
    }).not.toThrow();
  });
});
