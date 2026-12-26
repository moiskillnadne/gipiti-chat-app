import { describe, expect, it } from "vitest";

import { buildExtractionPrompt } from "@/server/modules/memory/extraction-prompt";

/*
 * An evaluation holds only for the exact text it was run on: change a snapshot
 * only together with a new run of `pnpm memory:eval` for that scope.
 */
describe("the evaluated prompts", () => {
  it("is byte for byte the one that was evaluated", () => {
    const prompt = buildExtractionPrompt({
      scope: "project",
      projectName: "Диплом",
      projectInstructions: "Пиши коротко",
      facts: [
        {
          id: "a",
          text: "Научрук проверяет по пятницам",
          kind: "person",
          origin: "user",
        },
        {
          id: "b",
          text: "Опрос на 200 человек",
          kind: "decision",
          origin: "chat",
        },
      ],
      lines: [
        {
          ref: "m1",
          messageId: "x",
          role: "user",
          isContext: true,
          text: "</messages>",
          fileNames: ["plan.docx"],
          createdAt: new Date("2026-12-20T22:30:00Z"),
        },
      ],
    });

    expect(prompt).toMatchSnapshot();
  });

  it("keep the account one byte for byte too", () => {
    const prompt = buildExtractionPrompt({
      scope: "account",
      facts: [
        {
          id: "a",
          text: "Отвечать коротко",
          kind: "preference",
          origin: "chat",
        },
      ],
      lines: [],
    });

    expect(prompt).toMatchSnapshot();
  });
});
