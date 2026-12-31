import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ToolRunRenderer } from "@/components/tool-run-renderer";

vi.mock("@/components/elements/response", () => ({ Response: () => null }));

const reasoningPart = { type: "reasoning", text: "The user asks a question." };
const searchPart = {
  type: "tool-webSearch",
  toolCallId: "c1",
  state: "output-available",
  input: { query: "news" },
  output: { results: [{ url: "https://a.example/1" }] },
};

const renderStored = (parts: Record<string, unknown>[]): string =>
  renderToStaticMarkup(
    createElement(ToolRunRenderer, {
      group: { type: "run-group", parts } as never,
      isMessageLoading: false,
      isLastAssistantMessage: true,
    })
  );

describe("the time of a stored run, which nobody measured", () => {
  it("is left out of the title of a thought", () => {
    const markup = renderStored([reasoningPart]);

    expect(markup).toContain(">Подумал<");
    expect(markup).not.toContain("0 с");
  });

  it("is left out of the header of a search, with no separator at the end", () => {
    const markup = renderStored([searchPart]);

    expect(markup).toContain("1 запрос</span>");
    expect(markup).not.toContain("0 с");
    expect(markup).toContain("1 источник</span></span>");
  });
});
