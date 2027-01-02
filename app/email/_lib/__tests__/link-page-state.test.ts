import { describe, expect, it } from "vitest";

import {
  getSubscribeState,
  getUnsubscribeState,
} from "@/app/email/_lib/link-page-state";

const SUBSCRIBED = {
  maskedEmail: "a•••@example.ru",
  isSubscribed: true,
  canResubscribe: false,
};
const UNSUBSCRIBED = { ...SUBSCRIBED, isSubscribed: false };
const FRESH = { isHandled: false, hasFailed: false };

describe("getUnsubscribeState", () => {
  it("unsubscribes a subscriber once the page has loaded", () => {
    expect(getUnsubscribeState({ ...FRESH, view: SUBSCRIBED })).toBe(
      "unsubscribing"
    );
  });

  it("says so at once when there is nothing to withdraw", () => {
    expect(getUnsubscribeState({ ...FRESH, view: UNSUBSCRIBED })).toBe(
      "unsubscribed"
    );
  });

  it("does not unsubscribe again after the link has been acted on", () => {
    expect(
      getUnsubscribeState({ ...FRESH, isHandled: true, view: SUBSCRIBED })
    ).toBe("resubscribed");
    expect(
      getUnsubscribeState({ ...FRESH, isHandled: true, view: UNSUBSCRIBED })
    ).toBe("unsubscribed");
  });

  it("shows a bad link when there is nothing behind it", () => {
    expect(getUnsubscribeState({ ...FRESH, view: null })).toBe("bad_link");
  });

  it("leaves it to the POST when the account could not be read", () => {
    expect(getUnsubscribeState({ ...FRESH, view: "unreadable" })).toBe(
      "unsubscribing"
    );
  });

  it("shows the failure of a form sent without a script", () => {
    expect(
      getUnsubscribeState({ ...FRESH, hasFailed: true, view: SUBSCRIBED })
    ).toBe("failed");
  });
});

describe("getSubscribeState", () => {
  it("asks whoever is not subscribed", () => {
    expect(getSubscribeState(UNSUBSCRIBED)).toBe("question");
  });

  it("does not ask a subscriber again", () => {
    expect(getSubscribeState(SUBSCRIBED)).toBe("subscribed");
  });

  it("blames the link only when there is nothing behind it", () => {
    expect(getSubscribeState(null)).toBe("bad_link");
  });

  it("does not blame the link for a read that failed", () => {
    expect(getSubscribeState("unreadable")).toBe("failed");
  });
});
