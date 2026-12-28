import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { Response } from "@/components/elements/response";

const receivedConfigs: unknown[] = [];

vi.mock("streamdown", () => ({
  Streamdown: ({ mermaidConfig }: { mermaidConfig?: unknown }): ReactNode => {
    receivedConfigs.push(mermaidConfig);
    return null;
  },
}));

describe("Response diagrams", () => {
  it("should draw them in a sandboxed frame, whatever the caller asks", () => {
    renderToStaticMarkup(
      createElement(
        Response,
        { mermaidConfig: { securityLevel: "loose" } },
        "text"
      )
    );

    expect(receivedConfigs).toEqual([{ securityLevel: "sandbox" }]);
  });
});
