import { describe, expect, it, vi } from "vitest";

import { isBotUserAgent } from "@/server/modules/analytics/is-bot-user-agent";
import { toAnalyticsEventRows } from "@/server/modules/analytics/record-analytics-events";

vi.mock("@/server/db/connection", () => ({ db: {} }));

const RECEIVED_AT = new Date("2026-12-29T12:00:00.000Z");
const ORIGIN = {
  anonymousId: null,
  userId: null,
  country: null,
  receivedAt: RECEIVED_AT,
  app: null,
};

const event = (occurredAt: number, props: object = {}) => ({
  id: "5a1e0f64-2b7c-4d3e-9a8b-0c1d2e3f4a5b",
  name: "signup_started",
  props,
  context: {},
  path: null,
  sessionId: null,
  occurredAt,
});

describe("toAnalyticsEventRows", () => {
  it.each([
    ["waited in the buffer", 95_000, 5000],
    ["from a clock ahead", 200_000, 0],
    ["older than a minute", 0, 60_000],
  ])("dates an event that %s", (_label, occurredAt, age) => {
    const { rows } = toAnalyticsEventRows(
      { sentAt: 100_000, events: [event(occurredAt)] },
      ORIGIN
    );

    expect(rows[0].createdAt).toEqual(new Date(RECEIVED_AT.getTime() - age));
  });

  it("removes what jsonb would refuse", () => {
    const { rows } = toAnalyticsEventRows(
      {
        sentAt: 0,
        events: [
          {
            ...event(0),
            name: "message_sent",
            props: {
              modelId: "a\u0000b\ud800",
              mode: "text",
              isFirstInChat: true,
              hasAttachments: false,
            },
          },
        ],
      },
      ORIGIN
    );

    expect(rows[0].props).toMatchObject({ modelId: "ab\ufffd" });
  });
});

describe("isBotUserAgent", () => {
  it.each([
    [null, true],
    ["Googlebot/2.1", true],
    ["curl/8.4.0", true],
    ["Mozilla/5.0 (Linux; Android 13; CUBOT P80) Chrome/130", false],
    ["Mozilla/5.0 (Windows) Chrome/130 YaBrowser/24.1 Safari/537", false],
  ])("answers for %s", (userAgent, expected) => {
    expect(isBotUserAgent(userAgent)).toBe(expected);
  });
});
