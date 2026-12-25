import { describe, expect, it } from "vitest";
import {
  appendInstructionLine,
  INSTRUCTION_CHIPS,
  INSTRUCTIONS_LIMIT,
} from "@/components/projects/home/model/instructions";
import { shouldShowEarlierChatsNotice } from "@/components/projects/home/model/notice";
import messages from "@/messages/ru.json" with { type: "json" };
import { updateProjectInputSchema } from "@/server/api/v1/_schemas/project";

const PROJECT_ID = "3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

describe("instructions", () => {
  it.each(INSTRUCTION_CHIPS)("has a label and a line for %s", (chip) => {
    const texts = messages.projects.home.chips[chip];

    expect(texts.label).toBeTruthy();
    expect(texts.line).toBeTruthy();
  });

  it("starts an empty text with the line", () => {
    expect(appendInstructionLine("  \n", "Роль")).toBe("Роль");
  });

  it("adds the line on a line of its own", () => {
    expect(appendInstructionLine("Пиши коротко.\n\n", "Тон")).toBe(
      "Пиши коротко.\nТон"
    );
  });

  it("uses the server's limit", () => {
    const accepts = (length: number): boolean =>
      updateProjectInputSchema.safeParse({
        projectId: PROJECT_ID,
        instructions: "a".repeat(length),
      }).success;

    expect(accepts(INSTRUCTIONS_LIMIT)).toBe(true);
    expect(accepts(INSTRUCTIONS_LIMIT + 1)).toBe(false);
  });
});

describe("earlier chats notice", () => {
  const state = {
    usageCount: 3,
    isArchived: false,
    chatCount: 0,
    isDismissed: false,
  };

  it("shows for a used project with no chats", () => {
    expect(shouldShowEarlierChatsNotice(state)).toBe(true);
  });

  it.each([
    { usageCount: 0 },
    { isArchived: true },
    { chatCount: 1 },
    { chatCount: undefined },
    { isDismissed: true },
    { isDismissed: undefined },
  ])("does not show with %j", (change) => {
    expect(shouldShowEarlierChatsNotice({ ...state, ...change })).toBe(false);
  });
});
