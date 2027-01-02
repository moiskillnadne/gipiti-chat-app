import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WIDGET_CANCELLED_REASON } from "@/client/shared/analytics/track-payment";
import { isTopupMuted, storeTopup } from "../top-up-recovery";
import {
  createTopupWidgetMute,
  PROVISIONAL_MUTE_WINDOW_MS,
} from "../topup-widget-mute";

const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";

let page: EventTarget & { visibilityState: string };
let view: EventTarget;

const hidePage = (): void => {
  page.visibilityState = "hidden";
  page.dispatchEvent(new Event("visibilitychange"));
};

const closeWidget = () => {
  const mute = createTopupWidgetMute(INTENT_ID);
  mute.onFail(WIDGET_CANCELLED_REASON);
  mute.onComplete(false);

  return mute;
};

describe("createTopupWidgetMute", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const entries = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    });
    page = Object.assign(new EventTarget(), { visibilityState: "visible" });
    view = new EventTarget();
    vi.stubGlobal("document", page);
    vi.stubGlobal("window", view);
    storeTopup({
      intentId: INTENT_ID,
      expiresAt: "2030-01-01T12:30:00.000Z",
      amountMajor: 500,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("mutes a closed widget", () => {
    closeWidget();

    expect(isTopupMuted(INTENT_ID)).toBe(true);
  });

  it("lifts the mute when the page is hidden within the window", () => {
    closeWidget();
    vi.advanceTimersByTime(PROVISIONAL_MUTE_WINDOW_MS - 1);

    hidePage();

    expect(isTopupMuted(INTENT_ID)).toBe(false);
  });

  it("lifts the mute on pagehide", () => {
    closeWidget();

    view.dispatchEvent(new Event("pagehide"));

    expect(isTopupMuted(INTENT_ID)).toBe(false);
  });

  it("keeps the mute when the page is hidden later", () => {
    closeWidget();
    vi.advanceTimersByTime(PROVISIONAL_MUTE_WINDOW_MS);

    hidePage();

    expect(isTopupMuted(INTENT_ID)).toBe(true);
  });

  it("does not mute a widget closed on a page already hidden", () => {
    page.visibilityState = "hidden";

    closeWidget();

    expect(isTopupMuted(INTENT_ID)).toBe(false);
  });

  it("mutes a decline, also once the widget is closed", () => {
    const mute = createTopupWidgetMute(INTENT_ID);

    mute.onFail("Insufficient funds");
    mute.onComplete(false);

    expect(isTopupMuted(INTENT_ID)).toBe(true);
  });

  it("lifts the mute of a decline when the page is left much later", () => {
    createTopupWidgetMute(INTENT_ID).onFail("Insufficient funds");
    vi.advanceTimersByTime(PROVISIONAL_MUTE_WINDOW_MS * 30);

    hidePage();

    expect(isTopupMuted(INTENT_ID)).toBe(false);
  });

  it("stops watching a decline a moment after the widget is closed", () => {
    const mute = createTopupWidgetMute(INTENT_ID);
    mute.onFail("Insufficient funds");

    mute.onComplete(false);
    vi.advanceTimersByTime(PROVISIONAL_MUTE_WINDOW_MS);
    hidePage();

    expect(isTopupMuted(INTENT_ID)).toBe(true);
  });

  it.each(["onSuccess", "onComplete"] as const)(
    "never lifts the mute of a payment reported by %s after a cancel",
    (callback) => {
      const mute = closeWidget();

      mute[callback](true);
      hidePage();

      expect(isTopupMuted(INTENT_ID)).toBe(true);
    }
  );
});
