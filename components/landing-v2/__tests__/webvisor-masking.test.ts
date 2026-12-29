import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PromptProvider } from "@/components/landing-v2/prompt-context";
import { PromptField } from "@/components/landing-v2/prompt-field";

/** The class list of the outermost element, or of the first `tag`. */
const readClasses = (markup: string, tag = "[a-z]+"): string[] =>
  new RegExp(`<${tag}\\b[^>]*?\\sclass="([^"]*)"`)
    .exec(markup)?.[1]
    .split(" ") ?? [];

const renderField = (): string =>
  renderToStaticMarkup(
    createElement(PromptProvider, null, createElement(PromptField))
  );

describe("what Webvisor may record of the home page's field", () => {
  it("hides the field with everything in it", () => {
    expect(readClasses(renderField())).toContain("ym-hide-content");
  });

  it("records no keystrokes in it", () => {
    expect(readClasses(renderField(), "textarea")).toContain("ym-disable-keys");
  });
});
