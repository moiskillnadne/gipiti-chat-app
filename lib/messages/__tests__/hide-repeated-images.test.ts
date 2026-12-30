import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Response } from "@/components/elements/response";
import {
  getGeneratedImageUrls,
  hideRepeatedImages,
} from "@/lib/messages/hide-repeated-images";
import type { ChatMessage } from "@/lib/types";

const URL = "https://store.public.blob.vercel-storage.com/generated-1-ab.png";
const OTHER = "https://store.public.blob.vercel-storage.com/generated-2-cd.png";

/** An image, a link, or any part of their markup or address. */
const TRACE_OF_THE_REPEAT = /<img|<a |!|\]\(|blob\.vercel|https/;

const hide = (text: string): string => hideRepeatedImages(text, [URL]);

const render = (text: string): string =>
  renderToStaticMarkup(createElement(Response, null, text));

describe("hideRepeatedImages", () => {
  it.each([
    ["an image", `![a cat](${URL})`],
    ["an image with a title", `![a cat](${URL} "A cat")`],
    ["an address in angle brackets", `![a cat](<${URL}>)`],
    ["brackets in the description", `![a [big] cat](${URL})`],
    ["an image wrapped in a link", `[![a cat](${URL})](${URL})`],
    ["a list item", `- ![a cat](${URL})`],
    ["two repeats", `![a](${URL})\n\n![b](${URL})`],
  ])("should leave nothing of %s", (_name, text) => {
    expect(hide(text)).toBe("");
  });

  it.each([
    ["between paragraphs", `One.\n\n![a](${URL})\n\nTwo.`, "One.\n\nTwo."],
    ["at the start", `![a](${URL})\n\nDone.`, "Done."],
    ["at the end", `Done.\n\n![a](${URL})\n`, "Done."],
    ["on a line of a paragraph", `One\n![a](${URL})\nTwo`, "One\nTwo"],
    ["in a sentence", `Here ![a](${URL}) it is.`, "Here it is."],
    ["at the end of a sentence", `Here: ![a](${URL})`, "Here:"],
  ])("should leave no blank space %s", (_name, text, expected) => {
    expect(hide(text)).toBe(expected);
  });

  it.each([
    ["an image of another address", `![a](${OTHER})`],
    ["a longer address", `![a](${URL}?download=1)`],
    ["a link to the picture", `[download](${URL})`],
    ["a bare address", `The file: ${URL}`],
    ["a fenced block", `\`\`\`md\n![a](${URL})\n\`\`\``],
    ["an open fenced block", `\`\`\`md\n![a](${URL})`],
    ["a fence in a list", `- item\n\n    ~~~\n    ![a](${URL})\n    ~~~`],
    ["inline code", `Write \`![a](${URL})\` to show it.`],
    ["an escaped mark", `\\![a](${URL})`],
    ["an exclamation", "Done!"],
    ["an unfinished image of another address", "![a](https://example.com/x"],
  ])("should keep %s", (_name, text) => {
    expect(hide(text)).toBe(text);
  });

  it("should keep the other images beside a repeat", () => {
    expect(hide(`![old](${OTHER})\n\n![new](${URL})`)).toBe(`![old](${OTHER})`);
  });

  it("should keep every image when the message drew no picture", () => {
    const text = `![a](${URL})`;

    expect(hideRepeatedImages(text, [])).toBe(text);
  });

  it.each([
    ["an image", `Done.\n\n![a cat](${URL} "A cat")`],
    ["an address in angle brackets", `Done.\n\n![a cat](<${URL}>)`],
    ["a linked image", `Done.\n\n[![a cat](${URL})](${URL})`],
  ])("should show nothing of %s while it streams", (_name, text) => {
    for (let length = "Done.\n\n".length; length <= text.length; length++) {
      const markup = render(hide(text.slice(0, length)));

      expect(markup, text.slice(0, length)).toContain(">Done.</p>");
      expect(markup, text.slice(0, length)).not.toMatch(TRACE_OF_THE_REPEAT);
    }
  });
});

describe("getGeneratedImageUrls", () => {
  it("should take only the finished pictures of generateImage", () => {
    const parts = [
      {
        type: "tool-generateImage",
        state: "output-available",
        output: { imageUrl: URL },
      },
      { type: "tool-generateImage", state: "input-available" },
      {
        type: "tool-generateImage",
        state: "output-available",
        output: { imageUrl: undefined },
      },
      { type: "file", url: OTHER },
      { type: "text", text: "Done." },
    ] as unknown as ChatMessage["parts"];

    expect(getGeneratedImageUrls(parts)).toEqual([URL]);
  });
});
