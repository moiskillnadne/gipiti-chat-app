import { describe, expect, it, vi } from "vitest";
import { describeCalendarTargets } from "@/server/modules/integrations/describe-calendar-targets";

const readTool = {
  name: "get_event",
  description: "",
  inputSchema: {},
  isWrite: false,
};

const answerWith = (body: object) => ({
  content: [{ type: "text", text: JSON.stringify(body) }],
});

const event = {
  id: "event1",
  status: "confirmed",
  summary: "Call",
  start: { dateTime: "2026-12-30T20:00:00Z", timeZone: "Europe/Moscow" },
};

const describeWith = async (
  answer: object,
  toolArguments: Record<string, unknown> = { eventId: "event1" }
) => {
  const read = vi.fn().mockResolvedValue(answer);
  const labels = await describeCalendarTargets({
    toolName: "delete_event",
    toolArguments,
    tools: [readTool],
    read,
  });

  return { labels, read };
};

describe("describeCalendarTargets", () => {
  it("names the event with its start in its own zone", async () => {
    const { labels, read } = await describeWith(answerWith(event), {
      eventId: "event1",
      calendarId: "primary",
      sendUpdates: "all",
    });

    expect(labels).toEqual({
      event1: "Call · 30 декабря 2026, 23:00 (Europe/Moscow)",
    });
    expect(read).toHaveBeenCalledWith("get_event", {
      eventId: "event1",
      calendarId: "primary",
    });
  });

  it.each([
    ["an all-day event", { date: "2026-01-02" }, "Call · 2 января 2026"],
    [
      "an offset without a zone",
      { dateTime: "2026-01-02T10:30:00+03:00" },
      "Call · 2 января 2026, 10:30 (UTC+03:00)",
    ],
    ["a zone that is not one", { dateTime: "x", timeZone: "Nowhere" }, "Call"],
  ])("reads %s", async (_case, start, label) => {
    const { labels } = await describeWith(answerWith({ ...event, start }));

    expect(labels.event1).toBe(label);
  });

  it.each([
    [
      "a whole series",
      { recurrence: ["RRULE:FREQ=WEEKLY"] },
      "повторяющееся, вся серия",
    ],
    ["one meeting", { recurringEventId: "base" }, "одна встреча из серии"],
  ])("says that a change reaches %s", async (_case, extra, note) => {
    const { labels } = await describeWith(answerWith({ ...event, ...extra }));

    expect(labels.event1).toBe(
      `Call · 30 декабря 2026, 23:00 (Europe/Moscow) · ${note}`
    );
  });

  it("says that an event has no title", async () => {
    const { labels } = await describeWith(
      answerWith({ id: "event1", summary: " " })
    );

    expect(labels.event1).toBe("Без названия");
  });

  it("gives no label for another instance of a recurring event", async () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);

    const { labels } = await describeWith(
      answerWith({ ...event, id: "event1_20260102T100000Z" })
    );

    expect(labels).toEqual({});
  });

  it("reads nothing without an event id", async () => {
    const { labels, read } = await describeWith(answerWith(event), {
      summary: "New",
    });

    expect(labels).toEqual({});
    expect(read).not.toHaveBeenCalled();
  });
});
