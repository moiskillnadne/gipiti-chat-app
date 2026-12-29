import { describe, expect, it } from "vitest";

import {
  type AskUserQuestion,
  askUserInputSchema,
  buildAnswersText,
  findPendingQuestions,
  getAskedQuestions,
} from "@/lib/chat/ask-user";
import type { ChatMessage } from "@/lib/types";

const question = (text = "Для кого?"): AskUserQuestion => ({
  question: text,
  options: [{ label: "Коллеги" }, { label: "Клиенты" }],
});

const askPart = (
  input: unknown = { questions: [question()] },
  state = "output-available"
): ChatMessage["parts"][number] =>
  ({
    type: "tool-askUser",
    toolCallId: "call-1",
    state,
    input,
    output: { status: "shown" },
  }) as ChatMessage["parts"][number];

const message = (
  role: ChatMessage["role"],
  parts: ChatMessage["parts"],
  id = "a1"
): ChatMessage => ({ id, role, parts });

describe("askUserInputSchema", () => {
  const options = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ label: `v${index}` }));

  it("accepts four questions with six options and a title", () => {
    const input = {
      title: "Уточню",
      questions: Array.from({ length: 4 }, () => ({
        question: "Q",
        options: options(6),
        isMultiple: true,
      })),
    };

    expect(askUserInputSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    ["no options (an open question)", 0],
    ["one option", 1],
  ])("accepts a question with %s", (_name, count) => {
    const input = { questions: [{ question: "Q", options: options(count) }] };

    expect(askUserInputSchema.safeParse(input).success).toBe(true);
  });

  it.each([
    ["no questions", { questions: [] }],
    [
      "five questions",
      { questions: Array.from({ length: 5 }, () => question()) },
    ],
    ["seven options", { questions: [{ question: "Q", options: options(7) }] }],
    ["an empty title", { title: "", questions: [question()] }],
    ["an empty question", { questions: [question("")] }],
  ])("refuses %s", (_name, input) => {
    expect(askUserInputSchema.safeParse(input).success).toBe(false);
  });
});

describe("getAskedQuestions", () => {
  it("returns the questions of a shown card", () => {
    expect(getAskedQuestions(askPart())?.questions).toEqual([question()]);
  });

  it.each([
    ["a call without a result", askPart(undefined, "input-available")],
    ["a failed call", askPart(undefined, "output-error")],
    ["a stored input of another shape", askPart({ questions: "?" })],
    ["a text part", { type: "text", text: "Q" } as const],
  ])("returns null for %s", (_name, part) => {
    expect(getAskedQuestions(part)).toBeNull();
  });
});

describe("findPendingQuestions", () => {
  it("puts the questions of every call into one card, in order", () => {
    const later = askPart({
      title: "Тон",
      questions: [question("Какой тон?")],
    });
    const last = askPart({
      title: "Ещё",
      questions: [question("Какой срок?")],
    });

    const pending = findPendingQuestions([
      message("assistant", [askPart(), later, askPart("?"), last]),
    ]);

    expect(pending).toEqual({
      messageId: "a1",
      input: {
        title: "Тон",
        questions: [
          question(),
          question("Какой тон?"),
          question("Какой срок?"),
        ],
      },
    });
  });

  it("stops at eight questions", () => {
    const four = askPart({
      questions: Array.from({ length: 4 }, () => question()),
    });

    const pending = findPendingQuestions([
      message("assistant", [four, four, four]),
    ]);

    expect(pending?.input.questions).toHaveLength(8);
  });

  it.each([
    ["no messages", []],
    [
      "the user answered",
      [
        message("assistant", [askPart()]),
        message("user", [{ type: "text", text: "ok" }], "u1"),
      ],
    ],
    [
      "the turn was stopped",
      [
        message("assistant", [
          askPart(),
          { type: "data-interrupted", data: { reason: "user" } },
        ]),
      ],
    ],
    ["there is no card", [message("assistant", [{ type: "text", text: "a" }])]],
  ])("returns null when %s", (_name, messages) => {
    expect(findPendingQuestions(messages)).toBeNull();
  });
});

describe("buildAnswersText", () => {
  it("writes one block per question with chosen and own answers", () => {
    const text = buildAnswersText(
      [question(), question("Какой тон?")],
      [
        { selected: ["Коллеги", "Клиенты"], own: "  и партнёры\nв том числе " },
        { selected: [], own: "деловой" },
      ],
      "Пропущено"
    );

    expect(text).toBe(
      "**Для кого?**  \nКоллеги; Клиенты; и партнёры\nв том числе\n\n" +
        "**Какой тон?**  \nделовой"
    );
  });

  it.each([
    ["no answer", null],
    ["an empty answer", { selected: [], own: "  " }],
  ])("writes the skipped label for %s", (_name, answer) => {
    expect(buildAnswersText([question()], [answer], "Пропущено")).toBe(
      "**Для кого?**  \nПропущено"
    );
  });

  it.each([
    ["-", "\\-"],
    ["===", "\\==="],
    ["  ---  ", "\\---"],
    ["да\n--\n=", "да\n\\--\n\\="],
    ["- - -", "\\- - -"],
    ["- пункт", "- пункт"],
  ])("keeps the own answer %j from making a heading", (own, written) => {
    expect(buildAnswersText([question()], [{ selected: [], own }], "-")).toBe(
      `**Для кого?**  \n${written}`
    );
  });

  it("writes a label on one line", () => {
    const answer = { selected: ["Коллеги\nи\n---"], own: "" };

    expect(buildAnswersText([question()], [answer], "-")).toBe(
      "**Для кого?**  \nКоллеги и ---"
    );
  });

  it("keeps the bold around a question with line breaks and asterisks", () => {
    const text = buildAnswersText([question("**Для\nкого?** ")], [null], "-");

    expect(text).toBe("**Для кого?**  \n-");
  });
});
