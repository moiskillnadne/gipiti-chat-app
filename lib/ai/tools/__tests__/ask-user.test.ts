import { asSchema } from "ai";
import { describe, expect, it } from "vitest";

import { askUser } from "@/lib/ai/tools/ask-user";

const validate = async (input: unknown) =>
  await asSchema(askUser.inputSchema).validate?.(input);

const run = async (questionText: string) =>
  await askUser.execute?.(
    {
      questions: [
        { question: questionText, options: [{ label: "a" }, { label: "b" }] },
      ],
    },
    {} as never
  );

describe("the askUser tool", () => {
  // Every request of a chat carries this text: a change must be read.
  it("is described to the model in these words", () => {
    expect(askUser.description).toMatchInlineSnapshot(`
      "Show the user a card with 1-4 questions; your turn ends there.

      Use it when the request can be understood in clearly different ways, a wrong guess would waste the user's time (a long text, a document, a presentation, a plan, code, a paid image) and the likely answers are few or short; also when the user asks to be asked questions first.

      Do not use it for: simple or factual questions, chat, translation, small edits; when a sensible default exists (use it and say so); to ask permission or to confirm; for what the user already said or the chat, project or memory context answers; right after the user has answered a card, unless something new is needed.

      Ask only what changes the result, with the fewest questions. When you need a clarification, use this tool instead of writing the questions as text. A question whose answer cannot be listed gets an empty "options" list and a text field, never made-up options such as "I will write it". Write one short sentence before the call and nothing after it; do not repeat the questions in text. Call it once with all the questions, alone, not together with other tools."
    `);
  });

  it("accepts an open question and refuses one without the list", async () => {
    const accepted = await validate({
      questions: [{ question: "Q", options: [] }],
    });
    const refused = await validate({ questions: [{ question: "Q" }] });

    expect(accepted?.success).toBe(true);
    expect(refused?.success).toBe(false);
  });

  it("returns the same result whatever was asked", async () => {
    const first = await run("First?");
    const second = await run("Second?");

    expect(first).toMatchObject({ status: "shown" });
    expect(second).toEqual(first);
  });
});
