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

const hide = (text: string, isWriting = false): string =>
  hideRepeatedImages(text, [URL], { isWriting });

const render = (text: string): string =>
  renderToStaticMarkup(createElement(Response, null, text));

const IMAGE = `![a cat](${URL})`;

describe("hideRepeatedImages", () => {
  it.each([
    ["the whole text", IMAGE, ""],
    ["between paragraphs", `One.\n\n${IMAGE}\n\nTwo.`, "One.\n\nTwo."],
    ["at the start", `${IMAGE}\n\nDone.`, "Done."],
    ["at the end", `Done.\n\n${IMAGE}\n`, "Done."],
    ["on a line of a paragraph", `One\n${IMAGE}\nTwo`, "One\nTwo"],
    ["twice", `${IMAGE}\n\n${IMAGE}\n\nDone.`, "Done."],
    ["after one blank line", `One.\n\n${IMAGE}\nTwo.`, "One.\n\nTwo."],
    ["in a sentence", `Here ${IMAGE} it is.`, "Here it is."],
    ["at the end of a sentence", `Here: ${IMAGE}`, "Here:"],
    ["at the start of a sentence", `${IMAGE} is ready.`, "is ready."],
    ["beside bold text", `**Here** ${IMAGE}`, "**Here**"],
    ["after inline code", `Run \`x\`: ${IMAGE}`, "Run `x`:"],
    ["after a fenced block", `\`\`\`\na\n\`\`\`\n${IMAGE}`, "```\na\n```"],
  ])("should hide the repeat %s", (_name, text, expected) => {
    expect(hide(text)).toBe(expected);
    expect(hide(text, true)).toBe(expected);
  });

  it.each([
    ["an image of another address", `![a](${OTHER})`],
    ["a longer address", `![a](${URL}?download=1)`],
    ["a link to the picture", `[download](${URL})`],
    ["a bare address", `The file: ${URL}`],
    ["a list item", `1. ${IMAGE}\n   A cat\n2. Two`],
    ["a bullet", `- ${IMAGE}`],
    ["an indented line", `- item\n\n  ${IMAGE}`],
    ["a line with an indented one under it", `${IMAGE}\n    A cat`],
    ["a table row", `| a | ${IMAGE} |`],
    ["a quote", `> ${IMAGE}`],
    ["a heading", `## ${IMAGE}`],
    ["a line that would become a list", `${IMAGE} - one`],
    ["bold", `**${IMAGE}**`],
    ["italic", `_${IMAGE}_`],
    ["a link around it", `[${IMAGE}](${URL})`],
    ["a title", `![a](${URL} "A cat")`],
    ["angle brackets", `![a](<${URL}>)`],
    ["HTML", `<p>${IMAGE}</p>`],
    ["two images on a line", `${IMAGE} ${IMAGE}`],
    ["a fenced block", `\`\`\`md\n${IMAGE}\n\`\`\``],
    ["an open fenced block", `\`\`\`md\n${IMAGE}`],
    ["a fence in a list", `- item\n\n    ~~~\n    a\n${IMAGE}\n    ~~~`],
    ["inline code", `Wow! Write \`${IMAGE}\` to show it.`],
    ["inline code over two lines", `Write \`a\n${IMAGE}\n\` here.`],
    ["an escaped mark", `\\${IMAGE}`],
  ])("should keep %s as written", (_name, text) => {
    expect(hide(text)).toBe(text);
    expect(hide(text, true)).toBe(text);
  });

  it.each(["items![0]", "Done!", "Done.\n!", "See ![a]", "![a]("])(
    "should cut %j only while the answer is being written",
    (end) => {
      const text = `${IMAGE}\n\n${end}`;

      expect(hide(text)).toBe(end);
      expect(hide(end)).toBe(end);
    }
  );

  it("should cut the start of our address in a stopped answer", () => {
    expect(hide(`Done.\n\n![a](${URL.slice(0, 30)}`)).toBe("Done.");
  });

  it("should keep every image when the message drew no picture", () => {
    expect(hideRepeatedImages(IMAGE, [], { isWriting: true })).toBe(IMAGE);
  });

  it.each([
    ["alone on its line", `Done.\n\n${IMAGE}`, "Done.\n\n"],
    ["inside a line", `Done. ${IMAGE}`, "Done. "],
  ])(
    "should show nothing of an image %s while it streams",
    (_n, text, start) => {
      for (let length = start.length; length <= text.length; length++) {
        const markup = render(hide(text.slice(0, length), true));

        expect(markup, text.slice(0, length)).toContain(">Done.</p>");
        expect(markup, text.slice(0, length)).not.toMatch(TRACE_OF_THE_REPEAT);
      }
    }
  );

  it.each(["![a](", "![](<", "![", "!", "`a` ", "[![a](", `${IMAGE}\n`])(
    "should take time in line with the length of %j repeated",
    (piece) => {
      const text = `${URL} ${piece.repeat(Math.ceil(250_000 / piece.length))}`;
      const startedAtMs = performance.now();

      hide(text, true);

      // A few ms when linear; several seconds when quadratic.
      expect(performance.now() - startedAtMs).toBeLessThan(1000);
    }
  );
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
