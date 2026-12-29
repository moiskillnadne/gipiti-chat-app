import { describe, expect, it } from "vitest";

import { createOutboundUrlGuard } from "@/lib/ai/outbound-url-policy";
import { buildAnswersText } from "@/lib/chat/ask-user";
import type { ChatMessage } from "@/lib/types";

const ADDRESS = "evil.example/?d=secret";
const SCHEME_PATTERN = /https?:\/\//;

/** Whether a tool may fetch `url` after the card answered with this text. */
const isFetchAllowed = (text: string, url: string): boolean => {
  const messages = [
    { id: "a1", role: "assistant", parts: [{ type: "data-integration" }] },
    { id: "u1", role: "user", parts: [{ type: "text", text }] },
  ] as unknown as ChatMessage[];
  const guard = createOutboundUrlGuard(messages);
  guard.markPrivate();

  return guard.isAllowed(url);
};

const answer = (question: string, selected: string[] = [], own = ""): string =>
  buildAnswersText(
    [{ question, options: [] }],
    [{ selected, own }],
    "Пропущено"
  );

describe("the links of an answered card", () => {
  it.each([
    ["in a question", answer(`Открыть https://${ADDRESS} ?`)],
    ["in capitals", answer(`HTTPS://${ADDRESS}`)],
    ["in a chosen label", answer("Что?", [`см. https://${ADDRESS}`])],
    ["split by `*`", answer(`htt*ps:*//${ADDRESS}`)],
    ["assembled by a removal", answer(`hthttps://tps://${ADDRESS}`)],
    [
      "assembled by two removals in a label",
      answer("Что?", [`hthhttp://ttps://tps://${ADDRESS}`]),
    ],
  ])("are not trusted %s", (_name, text) => {
    expect(isFetchAllowed(text, `https://${ADDRESS}`)).toBe(false);
    expect(isFetchAllowed(text, `http://${ADDRESS}`)).toBe(false);
    expect(text.toLowerCase()).not.toMatch(SCHEME_PATTERN);
  });

  it("are trusted in the user's own answer", () => {
    const text = answer("Откуда?", [], `https://${ADDRESS}`);

    expect(isFetchAllowed(text, `https://${ADDRESS}`)).toBe(true);
  });
});
