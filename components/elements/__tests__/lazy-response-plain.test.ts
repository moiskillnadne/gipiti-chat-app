import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlainResponse } from "@/components/elements/lazy-response";

describe("the text shown while the renderer is not here", () => {
  it("shows the markup of a message as text, never as HTML", () => {
    const html = renderToStaticMarkup(
      createElement(PlainResponse, null, '<img src="x" onerror="alert(1)">')
    );

    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });

  it("keeps the reasoning of a message out, as the renderer does", () => {
    const html = renderToStaticMarkup(
      createElement(PlainResponse, null, "<think>secret</think>\n\nAnswer")
    );

    expect(html).toContain("Answer");
    expect(html).not.toContain("secret");
  });
});
