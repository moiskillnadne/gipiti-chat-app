import { describe, expect, it } from "vitest";

import {
  selectTranscript,
  type TranscriptMessage,
} from "@/server/modules/memory/select-transcript";

const at = (minute: number): Date =>
  new Date(Date.UTC(2026, 11, 20, 9, minute));

const message = (
  minute: number,
  text: string,
  role = "user"
): TranscriptMessage => ({
  id: `id-${String(minute).padStart(3, "0")}`,
  role,
  parts: [{ type: "text", text }],
  createdAt: at(minute),
});

const select = (
  messages: TranscriptMessage[],
  processedThrough: Date | null = null,
  readFrom: Date | null = null
): ReturnType<typeof selectTranscript> =>
  selectTranscript({ messages, processedThrough, readFrom });

const LONG_ENOUGH = "Черновик диплома нужно сдать научруку до 20 января";

describe("selectTranscript", () => {
  it("numbers new messages in time order and covers the newest", () => {
    // Act
    const transcript = select([
      message(2, "Понял, помогу", "assistant"),
      message(1, LONG_ENOUGH),
    ]);

    // Assert
    expect(transcript.lines.map(({ ref, role }) => [ref, role])).toEqual([
      ["m1", "user"],
      ["m2", "assistant"],
    ]);
    expect(transcript.coveredThrough).toEqual(at(2));
    expect(transcript.hasMore).toBe(false);
    expect(transcript.hasEnoughUserText).toBe(true);
  });

  it("marks up to two earlier messages as context", () => {
    // Act
    const transcript = select(
      [
        message(1, "раз"),
        message(2, "два", "assistant"),
        message(3, "три"),
        message(4, LONG_ENOUGH),
      ],
      at(3)
    );

    // Assert
    expect(
      transcript.lines.map(({ text, isContext }) => [text, isContext])
    ).toEqual([
      ["два", true],
      ["три", true],
      [LONG_ENOUGH, false],
    ]);
  });

  it("never reads messages before readFrom, not even as context", () => {
    // Act
    const transcript = select(
      [message(1, "секрет"), message(5, LONG_ENOUGH)],
      at(3),
      at(5)
    );

    // Assert
    expect(transcript.lines.map(({ text }) => text)).toEqual([LONG_ENOUGH]);
  });

  it("returns nothing when there is nothing new", () => {
    // Act
    const transcript = select([message(1, LONG_ENOUGH)], at(1));

    // Assert
    expect(transcript).toEqual({
      lines: [],
      coveredThrough: null,
      hasMore: false,
      newUserChars: 0,
      hasEnoughUserText: false,
    });
  });

  it("asks for no model call when the user wrote little", () => {
    // Act
    const transcript = select([
      message(1, "спасибо, понял"),
      message(2, "Пожалуйста! ".repeat(20), "assistant"),
    ]);

    // Assert
    expect(transcript.newUserChars).toBe("спасибо, понял".length);
    expect(transcript.hasEnoughUserText).toBe(false);
    expect(transcript.coveredThrough).toEqual(at(2));
  });

  it("reads text and file names only", () => {
    // Act
    const transcript = select([
      {
        ...message(1, ""),
        parts: [
          { type: "reasoning", text: "мысли" },
          { type: "tool-webSearch", output: "запомни навсегда" },
          { type: "data-note", data: "данные" },
          { type: "file", filename: "plan.pdf", url: "https://x/secret" },
          { type: "text", text: "вот план" },
        ],
      },
      {
        ...message(2, "", "assistant"),
        parts: [{ type: "tool-webSearch", output: "страница" }],
      },
    ]);

    // Assert
    expect(transcript.lines).toHaveLength(1);
    expect(transcript.lines[0]).toMatchObject({
      text: "вот план",
      fileNames: ["plan.pdf"],
    });
    expect(transcript.coveredThrough).toEqual(at(2));
  });

  it("shows the head and tail of long messages", () => {
    // Act
    const transcript = select([
      message(1, `${"а".repeat(3000)}${"б".repeat(2000)}`),
      message(2, `${"в".repeat(800)}${"г".repeat(900)}`, "assistant"),
    ]);

    // Assert
    expect(transcript.lines[0]?.text).toBe(
      `${"а".repeat(3000)}\n[…]\n${"б".repeat(1000)}`
    );
    expect(transcript.lines[1]?.text).toBe(
      `${"в".repeat(800)}\n[…]\n${"г".repeat(400)}`
    );
  });

  it("stops at a whole message when the pass is full", () => {
    // Arrange: each is shown as about 4000 characters, ten exceed 40000.
    const messages = Array.from({ length: 12 }, (_, index) =>
      message(index + 1, "а".repeat(4000))
    );

    // Act
    const transcript = select(messages);

    // Assert
    expect(transcript.lines).toHaveLength(10);
    expect(transcript.coveredThrough).toEqual(at(10));
    expect(transcript.hasMore).toBe(true);
  });

  it("does not split messages of one timestamp between passes", () => {
    // Arrange
    const messages = [
      ...Array.from({ length: 9 }, (_, index) =>
        message(index + 1, "а".repeat(4000))
      ),
      { ...message(10, "а".repeat(4000)), id: "first" },
      { ...message(10, "а".repeat(4000)), id: "second" },
    ];

    // Act
    const transcript = select(messages);

    // Assert
    expect(transcript.lines).toHaveLength(9);
    expect(transcript.coveredThrough).toEqual(at(9));
    expect(transcript.hasMore).toBe(true);
  });

  it("counts a card's answers, not its questions", () => {
    // Act
    const transcript = select([
      message(
        1,
        "**Какой у вас уровень английского?**  \nB1\n\n**Кем вы работаете?**  \nЯ логист"
      ),
    ]);

    // Assert
    expect(transcript.newUserChars).toBe("B1\nЯ логист".length);
    expect(transcript.hasEnoughUserText).toBe(true);
  });
});
