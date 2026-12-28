import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionArguments } from "@/components/integrations/action-arguments";
import {
  formatArgument,
  formatArgumentValue,
} from "@/components/integrations/format-argument-value";

const TEXTS = { empty: "пусто", entityTypes: { Issue: "Задача" } };
const LABELS = { "id-1": "ENG-12 · Fix the thing" };

const format = (value: unknown): string =>
  formatArgumentValue(value, LABELS, TEXTS);

describe("formatArgumentValue", () => {
  it.each([
    ["an id with a name", { id: "id-1" }, "ENG-12 · Fix the thing"],
    ["an id without one", { id: "id-2" }, "id-2"],
    ["one simple field", { name: "Todo" }, "Todo"],
    ["a date", { date: "2026-01-02" }, "2026-01-02"],
    [
      "a typed target",
      { type: "Issue", id: "id-1" },
      "Задача: ENG-12 · Fix the thing",
    ],
    [
      "a target of an unknown type",
      { type: "Cycle", id: "id-2" },
      "Cycle: id-2",
    ],
    [
      "a list of references",
      [{ id: "id-1" }, { id: "id-2" }],
      "ENG-12 · Fix the thing\nid-2",
    ],
    ["a list of names", [{ name: "bug" }, { name: "ui" }], "bug\nui"],
    ["plain values", ["a", 2], "a, 2"],
    ["a cleared field", null, "пусто"],
    ["a blank string", "  ", "пусто"],
    ["an empty list", [], "пусто"],
    ["a list of blanks", [""], "пусто"],
  ])("shortens %s", (_case, value, expected) => {
    expect(format(value)).toBe(expected);
  });

  it.each([
    ["a flag, whose name carries the meaning", { remove: true }],
    ["an unknown single field", { add: "bug" }],
    ["a mixed object", { name: "Todo", color: "red" }],
    ["a blank only value", { name: "" }],
    ["a blank id", { id: " " }],
    ["a target with a blank id", { type: "Issue", id: "" }],
    ["a mixed list", [{ name: "bug" }, { add: "x" }]],
  ])("prints %s in full", (_case, value) => {
    expect(format(value)).toBe(JSON.stringify(value, null, 2));
  });

  it("keeps the id and adds its name inside what is printed in full", () => {
    const text = format({ id: "id-1", priority: 2 });

    expect(JSON.parse(text)).toEqual({
      id: "id-1 (ENG-12 · Fix the thing)",
      priority: 2,
    });
  });
});

describe("ActionArguments", () => {
  it("names the issue and the fields in Russian", () => {
    const html = renderToStaticMarkup(
      createElement(ActionArguments, {
        values: {
          state: { name: "Todo" },
          issue: { id: "id-1" },
          assignee: null,
        },
        labels: LABELS,
      })
    );

    expect(html).toContain("Задача");
    expect(html).toContain("ENG-12 · Fix the thing");
    expect(html).toContain("Статус");
    expect(html).toContain("пусто");
    expect(html).not.toContain("id-1");
    expect(html.indexOf("Задача")).toBeLessThan(html.indexOf("Статус"));
  });

  it("names an event by its id argument, and no other equal text", () => {
    const html = renderToStaticMarkup(
      createElement(ActionArguments, {
        values: { eventId: "event-1", description: "event-1" },
        labels: { "event-1": "Call · 30 декабря 2026, 23:00" },
      })
    );

    expect(html).toContain(">Call · 30 декабря 2026, 23:00</dd>");
    expect(html).toContain(">event-1</dd>");
  });

  it("labels the fields of a calendar event as Google names them", () => {
    const html = renderToStaticMarkup(
      createElement(ActionArguments, {
        values: {
          summary: "Call",
          startTime: "2026-01-02T10:00:00",
          endTime: "2026-01-02T11:00:00",
          timeZone: "Europe/Moscow",
          description: "Weekly",
          location: "Room",
          attendeeEmails: ["a@example.test"],
          calendarId: "primary",
        },
      })
    );

    for (const label of [
      "Название",
      "Начало",
      "Конец",
      "Часовой пояс",
      "Описание",
      "Место",
      "Участники",
      "Календарь",
    ]) {
      expect(html).toContain(`>${label}</dt>`);
    }
  });
});

describe("formatArgument with id arguments", () => {
  const labels = {
    "task-1": "DEV-1 · Title",
    "column-1": "Done · Sprint",
    "u1,u2": "Anna, Boris",
  };

  it.each([
    ["a plain id", "id", "task-1", "DEV-1 · Title"],
    ["a labelled list", "users", "u1,u2", "Anna, Boris"],
    ["a list left as written", "users", "u1,u3", "u1,u3"],
    ["other text equal to an id", "title", "task-1", "task-1"],
  ])("shows %s", (_case, name, value, expected) => {
    expect(formatArgument(name, value, labels, TEXTS)).toBe(expected);
  });

  it("names a column id beside it inside a task", () => {
    const text = formatArgument(
      "tasks",
      [{ id: "task-1", columnId: "column-1", title: null }],
      labels,
      TEXTS
    );

    expect(text).toContain('"column-1 (Done · Sprint)"');
    expect(text).toContain('"task-1 (DEV-1 · Title)"');
  });
});
