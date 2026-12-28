import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ToolRunRenderer } from "@/components/tool-run-renderer";

vi.mock("@/components/elements/response", () => ({ Response: () => null }));

const MODEL_ERROR = "The search failed. Nothing was charged for it.";

const render = (part: Record<string, unknown>): string =>
  renderToStaticMarkup(
    createElement(ToolRunRenderer, {
      group: { type: "run-group", parts: [part] } as never,
      isMessageLoading: false,
      isLastAssistantMessage: false,
    })
  );

describe("a failed lookup in the run", () => {
  it.each([
    ["tool-webSearch", { query: "news" }, "Поиск не удался:"],
    [
      "tool-extractUrl",
      { urls: ["https://a.example"] },
      "Не удалось прочитать страницу",
    ],
  ])(
    "of %s is told in Russian, not by the model's text",
    (type, input, text) => {
      const markup = render({
        type,
        toolCallId: "c1",
        state: "output-available",
        input,
        output: { error: MODEL_ERROR, results: [] },
      });

      expect(markup).toContain(text);
      expect(markup).not.toContain(MODEL_ERROR);
    }
  );
});
