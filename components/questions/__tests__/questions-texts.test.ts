import { describe, expect, it } from "vitest";

import {
  isAskingEligible,
  resolveIsOpen,
} from "@/components/questions/pending-questions-state";
import { questionsToText } from "@/components/questions/questions-to-text";
import { toStableKeys } from "@/components/questions/to-stable-keys";
import { askUser } from "@/lib/ai/tools/ask-user";
import type { ChatMessage } from "@/lib/types";
import messages from "@/messages/ru.json" with { type: "json" };

describe("resolveIsOpen", () => {
  const closed = { messageId: "a1", isOpen: false };
  const opened = { messageId: "a1", isOpen: true };

  it.each([
    { when: "nothing waits", id: null, choice: null, hasDraft: false },
    { when: "there is a draft", id: "a1", choice: null, hasDraft: true },
    { when: "it was closed", id: "a1", choice: closed, hasDraft: false },
  ])("is closed when $when", ({ id, choice, hasDraft }) => {
    expect(resolveIsOpen({ pendingMessageId: id, choice, hasDraft })).toBe(
      false
    );
  });

  it.each([
    { when: "the composer is empty", id: "a1", choice: null, hasDraft: false },
    { when: "opened over a draft", id: "a1", choice: opened, hasDraft: true },
    { when: "another was closed", id: "a2", choice: closed, hasDraft: false },
  ])("is open when $when", ({ id, choice, hasDraft }) => {
    expect(resolveIsOpen({ pendingMessageId: id, choice, hasDraft })).toBe(
      true
    );
  });
});

describe("isAskingEligible", () => {
  const idle = { isReadonly: false, isBusy: false };

  // "error" stays after a dropped stream whose answer was recovered.
  it.each(["ready", "error"] as const)(
    "asks when the status is %s",
    (status) => {
      expect(isAskingEligible({ ...idle, status })).toBe(true);
    }
  );

  it.each([
    { when: "submitted", ...idle, status: "submitted" as const },
    { when: "streaming", ...idle, status: "streaming" as const },
    { when: "read-only", ...idle, status: "ready" as const, isReadonly: true },
    { when: "busy", ...idle, status: "error" as const, isBusy: true },
  ])("does not ask while $when", ({ when: _when, ...options }) => {
    expect(isAskingEligible(options)).toBe(false);
  });
});

describe("questionsToText", () => {
  it("writes each question over its options", () => {
    const part = {
      type: "tool-askUser",
      toolCallId: "call-1",
      state: "output-available",
      input: {
        questions: [
          { question: "**Кому?**", options: [{ label: "Коллегам" }] },
          { question: "Название?", options: [] },
        ],
      },
      output: { status: "shown" },
    } as unknown as ChatMessage["parts"][number];

    expect(questionsToText([part])).toBe("Кому?\n- Коллегам\n\nНазвание?");
  });
});

describe("toStableKeys", () => {
  it("tells repeated texts apart", () => {
    expect(toStableKeys(["a", "b", "a"])).toEqual(["1:a", "1:b", "2:a"]);
  });
});

describe("the skipped answer", () => {
  it("is the word the tool explains to the model", async () => {
    const result = await askUser.execute?.({ questions: [] }, {} as never);

    expect(messages.chat.questions.skipped).toBe("Пропущено");
    expect(JSON.stringify(result)).toContain("«Пропущено»");
  });
});
