import { type ComponentProps, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ArticleContent } from "@/components/blog/article-content";
import { Response } from "@/components/elements/response";
import { ExternalImagesProvider } from "@/contexts/external-images-context";

const PRELOAD_LINKS = /<link rel="preload"[^>]*>/g;
const WRAPPER_START = /^<div class="[^"]*">/;
const WRAPPER_END = /<\/div>$/;

const render = (text: string): string =>
  renderToStaticMarkup(createElement(Response, null, text));

/** Drops the preload hints React adds for images, and the wrapper element. */
const renderBody = (text: string): string =>
  render(text)
    .replace(PRELOAD_LINKS, "")
    .replace(WRAPPER_START, "")
    .replace(WRAPPER_END, "");

describe("Response keeps the formatting of a message", () => {
  it("should keep the language of a fenced block for highlighting", () => {
    const markup = render("```js\nconst a = 1;\n```");

    expect(markup).toContain('data-code-block-container="true"');
    expect(markup).toContain('data-language="js"');
  });

  it("should keep inline code", () => {
    expect(render("run `pnpm check`")).toContain(
      'data-streamdown="inline-code">pnpm check</code>'
    );
  });

  it("should keep a table with its column alignment", () => {
    const markup = render("| a | b |\n| :-: | --- |\n| 1 | 2 |");

    expect(markup).toContain("<table");
    expect(markup).toContain("text-align:center");
  });

  it("should keep a task list with disabled checkboxes", () => {
    const markup = render("- [x] done\n- [ ] not yet");

    expect(markup).toContain("task-list-item");
    expect(markup).toContain('<input type="checkbox" disabled="" checked=""/>');
  });

  it.each([
    ["a line break", "a<br>b", "a<br/>b"],
    [
      "a disclosure",
      "<details><summary>More</summary>text</details>",
      "<details><summary>More</summary>text</details>",
    ],
    ["a subscript", "H<sub>2</sub>O", ">2</sub>"],
    ["a superscript", "x<sup>2</sup>", ">2</sup>"],
    ["a key", "<kbd>Esc</kbd>", "<kbd>Esc</kbd>"],
    ["a highlight", "<mark>this</mark>", "<mark>this</mark>"],
    ["a link", "[site](https://example.com)", 'href="https://example.com/"'],
    ["a mail link", "[mail](mailto:a@b.co)", 'href="mailto:a@b.co"'],
  ])("should keep %s", (_name, text, expected) => {
    expect(render(text)).toContain(expected);
  });

  it("should match footnote links with the prefixed ids", () => {
    const markup = render("text[^1]\n[^1]: note");

    expect(markup).toContain('href="#user-content-fn-1"');
    expect(markup).toContain('id="user-content-fn-1"');
    expect(markup).toContain('href="#user-content-fnref-1"');
    expect(markup).toContain('id="user-content-fnref-1"');
    expect(markup).toContain('aria-describedby="user-content-footnote-label"');
    expect(markup).toContain('id="user-content-footnote-label"');
    expect(markup).not.toContain("user-content-user-content");
    expect(markup).not.toContain('target="_blank"');
  });

  it.each([
    ["a display formula", "$$\nx^2\n$$", "katex-display"],
    ["an inline formula", "so $$x^2$$ holds", 'class="katex"'],
    ["a math fence", "```math\nx^2\n```", "katex-display"],
  ])("should draw %s with its layout styles", (_name, text, expected) => {
    const markup = render(text);

    expect(markup).toContain(expected);
    expect(markup).toContain('style="height:');
  });

  it("should not let a formula draw a box bigger than the limit", () => {
    expect(render("$$\\rule{9999em}{9999em}$$")).not.toContain("9999em;");
  });

  it("should keep a mermaid block", () => {
    expect(render("```mermaid\ngraph TD; A-->B\n```")).toContain(
      'data-streamdown="mermaid-block"'
    );
  });

  it.each([
    [
      "a stored file",
      "https://abc.public.blob.vercel-storage.com/u/1/a.png",
      "https://abc.public.blob.vercel-storage.com/u/1/a.png",
    ],
    ["another site", "https://example.com/a.png", "https://example.com/a.png"],
    ["a path", "/images/a.png", "/images/a.png"],
  ])("should show an image from %s", (_name, source, expected) => {
    expect(render(`![alt](${source})`)).toContain(`src="${expected}"`);
    expect(render(`<img src="${source}">`)).toContain(`src="${expected}"`);
  });
});

describe("Response cleans the markup of a message", () => {
  it.each([
    ["script", "<script>run()</script>"],
    ["iframe", '<iframe srcdoc="<p>x</p>">inner</iframe>'],
    ["object", '<object data="https://e.com/x"></object>'],
    ["embed", '<embed src="https://e.com/x">'],
    ["form", '<form action="https://e.com"></form>'],
    ["style", "<style>body { display: none }</style>"],
    ["link", '<link rel="stylesheet" href="https://e.com/x.css">'],
    ["meta", '<meta http-equiv="refresh" content="0;url=https://e.com">'],
    ["base", '<base href="https://e.com/">'],
    ["svg", '<svg onload="run()"><text>label</text></svg>'],
    ["picture", '<picture><source srcset="https://e.com/a.png"></picture>'],
    ["video", '<video src="https://e.com/a.mp4"></video>'],
  ])("should drop %s", (tagName, text) => {
    const markup = renderBody(`before ${text} after`);

    expect(markup).not.toMatch(new RegExp(`<${tagName}\\b`));
    expect(markup).not.toContain("e.com");
    expect(markup).not.toContain("run()");
    expect(markup).not.toContain("display: none");
  });

  it.each([
    ['<div onclick="run()" onmouseover="run()">text</div>'],
    ['<img src="/a.png" onerror="run()" onload="run()">'],
    ['<details ontoggle="run()" open><summary>a</summary>b</details>'],
  ])("should drop event handlers of %s", (text) => {
    expect(render(text)).not.toContain("run()");
  });

  it("should drop style and class attributes", () => {
    const markup = renderBody(
      '<div style="position:fixed;inset:0" class="fixed inset-0">text</div>'
    );

    expect(markup).toBe("<div>text</div>");
  });

  it.each([
    ['<a href="javascript:run()">go</a>'],
    ['<a href="data:text/html,<p>x</p>">go</a>'],
    ["[go](javascript:run())"],
    ["[go](data:text/html,x)"],
    ['<img src="data:text/html,x">'],
  ])("should drop the address of %s", (text) => {
    const markup = renderBody(text);

    expect(markup).not.toContain("javascript:");
    expect(markup).not.toContain("data:text");
  });

  it.each([
    ["closed", "<think>hidden thought</think>answer"],
    ["still streaming", "<think>\nhidden thought"],
    ["closed after a line", "<think>\nhidden thought\n</think>\n\nanswer"],
  ])("should hide reasoning that is %s", (_name, text) => {
    expect(render(text)).not.toContain("hidden thought");
  });
});

describe("Response where pictures from other sites are hidden", () => {
  const renderBlocked = (text: string): string =>
    renderToStaticMarkup(
      createElement(
        ExternalImagesProvider,
        { areBlocked: true } as ComponentProps<typeof ExternalImagesProvider>,
        createElement(Response, null, text)
      )
    );

  it.each([
    ["a fence", "```mermaid\ngraph TD; A-->B\n```"],
    [
      "a fence with a no-break space after the name",
      "```mermaid\u00a0\ngraph TD; A-->B\n```",
    ],
    [
      "a fence with more after a no-break space",
      "```mermaid\u00a0x\ngraph TD; A-->B\n```",
    ],
    [
      "HTML",
      '<pre><code class="language-mermaid">graph TD;\nA-->B</code></pre>',
    ],
    [
      "HTML with a no-break space in the class",
      '<pre><code class="language-mermaid\u00a0x">graph TD;\nA-->B</code></pre>',
    ],
    [
      "HTML with the name after a no-break space",
      '<pre><code class="language-\u00a0language-mermaid">graph TD;\nA-->B</code></pre>',
    ],
  ])("should show a diagram written as %s as its source", (_name, text) => {
    const markup = renderBlocked(text);

    expect(markup).not.toContain("mermaid-block");
    expect(markup).toContain('data-language="text"');
  });
});

describe("Response and reasoning written as text", () => {
  it("should hide reasoning with a blank line inside", () => {
    const markup = render("<think>\nfirst\n\nsecond\n</think>\n\nanswer");

    expect(markup).not.toContain("second");
    expect(markup).toContain("answer");
  });
});

describe("ArticleContent", () => {
  const renderArticle = (content: string): string =>
    renderToStaticMarkup(createElement(ArticleContent, { content }));

  it("should keep a local usage demo video", () => {
    expect(renderArticle('<video src="/videos/a.mp4"></video>')).toContain(
      'src="/videos/a.mp4"'
    );
  });

  it("should clean the markup of an article", () => {
    const markup = renderArticle(
      '<iframe src="https://e.com"></iframe><p style="color:red">x</p>'
    );

    expect(markup).not.toContain("<iframe");
    expect(markup).not.toContain("color:red");
  });
});
