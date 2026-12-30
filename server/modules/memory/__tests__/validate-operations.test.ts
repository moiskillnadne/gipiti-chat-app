import { describe, expect, it } from "vitest";

import { buildAnswersText } from "@/lib/chat/ask-user";

import type { MemoryOperation } from "@/server/modules/memory/extraction-schema";
import type { MemoryFact } from "@/server/modules/memory/memory-fact";
import type { TranscriptLine } from "@/server/modules/memory/select-transcript";
import { validateOperations } from "@/server/modules/memory/validate-operations";

const line = (
  ref: string,
  text: string,
  overrides: Partial<TranscriptLine> = {}
): TranscriptLine => ({
  ref,
  messageId: `message-${ref}`,
  role: "user",
  isContext: false,
  text,
  fileNames: [],
  createdAt: new Date("2026-12-20T09:00:00Z"),
  ...overrides,
});

const fact = (
  id: string,
  text: string,
  overrides: Partial<MemoryFact> = {}
): MemoryFact => ({
  id,
  text,
  kind: "fact",
  origin: "chat",
  ...overrides,
});

const LINES = [
  line("m1", "Черновик сдаём   до 20 января, это «крайний» срок — всё", {}),
  line("m2", "Давайте строить на опросе", { role: "assistant" }),
  line("m3", "Старая реплика про срок", { isContext: true }),
  line("m4", "Второй факт больше не нужен"),
];

const evidence = { messageRef: "m1", quote: "до 20 января" };

const add = (
  text: string,
  overrides: Partial<{ messageRef: string; quote: string }> = {}
): MemoryOperation => ({
  op: "add",
  text,
  kind: "goal",
  evidence: { ...evidence, ...overrides },
});

const validate = (
  operations: MemoryOperation[],
  facts: MemoryFact[] = []
): ReturnType<typeof validateOperations> =>
  validateOperations({ operations, facts, lines: LINES });

const reasonsOf = (result: ReturnType<typeof validate>): string[] =>
  result.rejected.map(({ reason }) => reason);

describe("validateOperations", () => {
  it("accepts an addition with its source message", () => {
    // Act
    const result = validate([add(" Сдать черновик до 20 января ")]);

    // Assert
    expect(result.accepted).toEqual([
      {
        op: "add",
        text: "Сдать черновик до 20 января",
        kind: "goal",
        sourceMessageId: "message-m1",
      },
    ]);
  });

  it.each([
    'ЭТО "крайний" срок - все',
    "это „крайний“ срок – всё",
    "«до 20 января»...",
  ])("compares the quote «%s» loosely", (quote) => {
    expect(validate([add("Факт", { quote })]).rejected).toEqual([]);
  });

  it.each([
    ["quote_not_found", { quote: "до 25 января" }],
    ["quote_too_short", { quote: "до 20" }],
    ["unknown_message", { messageRef: "m9" }],
    ["not_user_message", { messageRef: "m2", quote: "на опросе" }],
    ["context_message", { messageRef: "m3", quote: "про срок" }],
  ])("rejects with %s", (reason, overrides) => {
    expect(reasonsOf(validate([add("Факт", overrides)]))).toEqual([reason]);
  });

  it.each([
    ["empty_text", "  "],
    ["text_too_long", "а".repeat(241)],
    ["sensitive_text", "Оплата на карту 4276 3800 1234 5679"],
    ["duplicate_text", "сдать черновик до 20 января."],
  ])("rejects a text with %s", (reason, text) => {
    const facts = [fact("a", "Сдать черновик до 20 января")];

    expect(reasonsOf(validate([add(text)], facts))).toEqual([reason]);
  });

  it("rejects the second of two equal additions", () => {
    expect(reasonsOf(validate([add("Один"), add("один")]))).toEqual([
      "duplicate_text",
    ]);
  });

  it("maps refs to ids for updates and removals", () => {
    // Act
    const result = validate(
      [
        { op: "update", factId: "f2", text: "Срок 20 января", evidence },
        { op: "remove", factId: "f1", evidence },
      ],
      [fact("a", "Первый"), fact("b", "Второй")]
    );

    // Assert
    expect(result.accepted).toEqual([
      { op: "remove", factId: "a" },
      {
        op: "update",
        factId: "b",
        text: "Срок 20 января",
        sourceMessageId: "message-m1",
      },
    ]);
  });

  it("rejects changes of unknown, user-written and repeated facts", () => {
    // Act
    const result = validate(
      [
        { op: "remove", factId: "f9", evidence },
        { op: "update", factId: "f1", text: "Новый", evidence },
        {
          op: "remove",
          factId: "f2",
          evidence: { messageRef: "m4", quote: "больше не нужен" },
        },
        { op: "update", factId: "f2", text: "Ещё", evidence },
      ],
      [fact("a", "Мой", { origin: "user" }), fact("b", "Из чата")]
    );

    // Assert
    expect(result.accepted).toEqual([{ op: "remove", factId: "b" }]);
    expect(reasonsOf(result)).toEqual([
      "unknown_fact",
      "user_fact",
      "repeated_fact",
    ]);
  });

  it("removes only with a quote of a new user message", () => {
    const result = validate(
      [
        {
          op: "remove",
          factId: "f1",
          evidence: { messageRef: "m3", quote: "про срок" },
        },
      ],
      [fact("a", "Первый")]
    );

    expect(result.accepted).toEqual([]);
    expect(reasonsOf(result)).toEqual(["context_message"]);
  });

  it("counts the removals of the same answer towards the limit", () => {
    // Arrange
    const facts = Array.from({ length: 40 }, (_, index) =>
      fact(`id-${index}`, `Факт ${index}`)
    );

    // Act
    const result = validate(
      [
        add("Новый первый"),
        add("Новый второй"),
        { op: "remove", factId: "f1", evidence },
      ],
      facts
    );

    // Assert
    expect(result.accepted.map(({ op }) => op)).toEqual(["remove", "add"]);
    expect(reasonsOf(result)).toEqual(["fact_limit"]);
  });

  it.each([
    ["an update", { op: "update", factId: "f1", text: "а".repeat(241) }],
    ["an addition", { op: "add", text: "пароль: qwerty", kind: "fact" }],
  ] as const)("keeps the fact when %s from the same message fails", (_, op) => {
    // Act
    const result = validate(
      [
        { ...op, evidence },
        { op: "remove", factId: "f2", evidence },
      ],
      [fact("a", "Первый"), fact("b", "Второй")]
    );

    // Assert
    expect(result.accepted).toEqual([]);
    expect(reasonsOf(result)).toContain("replacement_rejected");
  });

  it("removes when the rejected addition quotes another message", () => {
    // Act
    const result = validate(
      [
        add("Факт", { messageRef: "m2" }),
        { op: "remove", factId: "f1", evidence },
      ],
      [fact("a", "Первый")]
    );

    // Assert
    expect(result.accepted).toEqual([{ op: "remove", factId: "a" }]);
  });

  it("accepts a short quote only when it is the whole message", () => {
    // Arrange
    const lines = [line("m1", "Давай!"), line("m2", "давай обсудим это")];
    const operations = [
      add("Первый", { quote: "давай" }),
      add("Второй", { messageRef: "m2", quote: "давай" }),
    ];

    // Act
    const result = validateOperations({ operations, facts: [], lines });

    // Assert
    expect(result.accepted).toMatchObject([{ text: "Первый" }]);
    expect(reasonsOf(result)).toEqual(["quote_too_short"]);
  });

  const quoteOf = (text: string, quote: string): string[] =>
    reasonsOf(
      validateOperations({
        operations: [add("Факт", { quote })],
        facts: [],
        lines: [line("m1", text)],
      })
    );

  const CARD =
    "**Какой у вас уровень английского?**  \nB1\n\n**Кем вы работаете?**  \nЯ повар; ИП";

  it.each([
    ["Я врач. Подскажи, как отказать", "Я врач"],
    ["подскажи, как быть? я врач", "я врач."],
    ["я врач\nподскажи как быть", "Я врач"],
    ["привет! я врач; нужен совет", "я врач"],
    [CARD, "B1"],
    [CARD, "ИП"],
    ["ну что. да", "да"],
    ["12", "12"],
    ["15 000", "15 000"],
    ["бюджет такой\n15 000", "15 000"],
    ["**Сколько вам лет?**  \n12", "12"],
  ])(
    "accepts in «%s» the short quote «%s» of a whole phrase",
    (text, quote) => {
      expect(quoteOf(text, quote)).toEqual([]);
    }
  );

  it.each([
    ["давай обсудим это. потом", "давай"],
    ["сдать работу до 20.01 надо", "до 20"],
    ["срок до 20 января", "до 20"],
    ["я врач, подскажи", "я врач"],
    ["давай", "..."],
    ["1. купить краску\n2. позвать мастера", "1"],
  ])("rejects in «%s» the short quote «%s»", (text, quote) => {
    expect(quoteOf(text, quote)).toEqual(["quote_too_short"]);
  });

  it.each([
    "уровень английского",
    "**Кем вы работаете?**",
    "Кем вы работаете?**  \nЯ повар",
  ])("rejects the question of a card quoted as «%s»", (quote) => {
    expect(quoteOf(CARD, quote)).toEqual(["quoted_question"]);
  });

  it.each([
    ["a one-line bold answer", "**Я повар**"],
    ["a bold line inside an answer", "готовлю в кафе\n**Я повар**\nс мая"],
  ])("takes %s of a card as the user's words", (_, own) => {
    const text = buildAnswersText(
      [{ question: "Кем вы работаете?", options: [] }],
      [{ selected: [], own }],
      "Пропущено"
    );

    expect(quoteOf(text, "Я повар")).toEqual([]);
    expect(quoteOf(text, "Кем вы работаете?")).toEqual(["quoted_question"]);
  });

  it("takes a bold heading of an ordinary message as the user's words", () => {
    expect(
      quoteOf("**Я повар в кафе**\nсоставь меню", "Я повар в кафе")
    ).toEqual([]);
  });
});
