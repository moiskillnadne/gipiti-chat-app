import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  listArticleHeadings,
  type ResolveImageSize,
  renderArticle,
} from "../render-article";

const DANGEROUS_MARKUP = /<script|<iframe|onerror|alert\(/;

const render = async (
  markdown: string,
  resolveImageSize?: ResolveImageSize
): Promise<string> =>
  renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      await renderArticle(markdown, { resolveImageSize })
    )
  );

describe("renderArticle: what an external author cannot do", () => {
  it("strips scripts, iframes and event handlers", async () => {
    // Arrange
    const markdown = [
      "<script>alert(1)</script>",
      '<iframe src="https://evil.example/"></iframe>',
      '<img src="/images/a.png" onerror="alert(2)">',
    ].join("\n\n");

    // Act
    const html = await render(markdown);

    // Assert
    expect(html).not.toMatch(DANGEROUS_MARKUP);
  });

  it("drops style attributes, frames and pictures with a srcset", async () => {
    // Act
    const html = await render(
      '<p style="color:red">x</p>\n\n<picture><source srcset="https://evil.example/a.png"></picture>'
    );

    // Assert
    expect(html).not.toContain("color:red");
    expect(html).not.toContain("evil.example");
  });

  it.each([
    "https://evil.example/pixel.png",
    "//evil.example/pixel.png",
    "/..//evil.example/pixel.png",
    "/%2e%2e//evil.example/pixel.png",
    "data:image/png;base64,AAAA",
  ])("drops the remote image %s", async (src) => {
    // Act
    const html = await render(`![track](${src})`);

    // Assert
    expect(html).not.toContain("<img");
    expect(html).not.toContain("evil.example");
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,x",
    "http://example.com/",
    "//evil.example/",
    "/.//evil.example/",
  ])("does not link to %s", async (href) => {
    // Act
    const html = await render(`[text](${href})`);

    // Assert
    expect(html).not.toContain("<a ");
    expect(html).toContain("[blocked]");
  });

  it.each([
    "https://evil.example/clip.mp4",
    "//evil.example/clip.mp4",
    "/..//evil.example/clip.mp4",
  ])("drops the remote video %s", async (src) => {
    // Act
    const html = await render(`<video src="${src}"></video>`);

    // Assert
    expect(html).not.toContain("evil.example");
  });
});

describe("renderArticle: what an article shows", () => {
  it("opens an https link to another site in a new tab, without the referrer", async () => {
    // Act
    const html = await render("[docs](https://example.com/page?a=1)");

    // Assert
    expect(html).toContain('href="https://example.com/page?a=1"');
    expect(html).toContain('rel="noopener noreferrer" target="_blank"');
  });

  it("keeps footnote links on the page", async () => {
    // Act
    const html = await render("text[^1]\n\n[^1]: note");

    // Assert
    expect(html).toContain('href="#user-content-fn-1"');
    expect(html).toContain('id="user-content-fn-1"');
    expect(html).not.toContain("user-content-user-content");
    expect(html).not.toContain('target="_blank"');
  });

  it("keeps site, gipiti.ru and mail links", async () => {
    // Act
    const html = await render(
      "[a](/models) [b](https://gipiti.ru) [c](mailto:x@gipiti.ru)"
    );

    // Assert
    expect(html).toContain('href="/models"');
    expect(html).toContain('href="https://gipiti.ru/"');
    expect(html).toContain('href="mailto:x@gipiti.ru"');
    expect(html).toContain('rel="noopener noreferrer" target="_blank"');
  });

  it("wraps a table and aligns its columns", async () => {
    // Act
    const html = await render("| a | b |\n|---|--:|\n| 1 | 2 |");

    // Assert
    expect(html).toContain('<div class="article-table"><table><thead>');
    expect(html).toContain('<th scope="col" style="text-align:right">b</th>');
  });

  it("highlights a code block and offers to copy it", async () => {
    // Act
    const html = await render("```bash\necho '<b>'\n```");

    // Assert
    expect(html).toContain('data-code-block-container="true"');
    expect(html).toContain("shiki github-dark");
    expect(html).toContain('aria-label="Скопировать код"');
    expect(html).not.toContain("<b>");
    expect(html).not.toContain("background-color");
  });

  it("does not fail on a language Shiki does not know", async () => {
    // Act
    const html = await render("```nonsense\nx\n```");

    // Assert
    expect(html).toContain("data-code-block-container");
  });

  it("shows a local video that downloads nothing by itself", async () => {
    // Act
    const html = await render(
      '<video src="/videos/a.mp4" poster="/videos/a.jpg" autoplay></video>'
    );

    // Assert
    expect(html).toContain('preload="none"');
    expect(html).toContain('poster="/videos/a.jpg"');
    expect(html).not.toContain("autoPlay");
    expect(html.toLowerCase()).not.toContain("autoplay");
  });

  it("serves an image of known size resized, with its dimensions", async () => {
    // Arrange
    const resolveImageSize = vi.fn(async () => ({ width: 1600, height: 900 }));

    // Act
    const html = await render("![alt](/images/blog/a.png)", resolveImageSize);

    // Assert
    expect(html).toContain('width="1600" height="900"');
    expect(html).toContain("/_next/image?url=%2Fimages%2Fblog%2Fa.png");
    expect(html).toContain('loading="lazy"');
    expect(html).not.toContain("<p>");
  });

  it("serves an image of unknown size as it is", async () => {
    // Act
    const html = await render("![alt](/images/other.png)");

    // Assert
    expect(html).toContain('src="/images/other.png"');
  });
});

describe("renderArticle: the options of the new public site", () => {
  it("gives the h2 headings the addresses the contents list uses", async () => {
    // Arrange
    const markdown = "## Первый **раздел**\n\n### Часть\n\n## Второй";

    // Act
    const headings = await listArticleHeadings(markdown);
    const html = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        await renderArticle(markdown, { hasHeadingIds: true })
      )
    );

    // Assert
    expect(headings).toEqual([
      { id: "s1", text: "Первый раздел" },
      { id: "s2", text: "Второй" },
    ]);
    expect(html).toContain('id="s1"');
    expect(html).toContain('id="s2"');
    expect(html).not.toContain('id="s3"');
  });

  it("highlights code with the theme it is asked for", async () => {
    // Arrange
    const markdown = "```bash\nexport A=1\n```";

    // Act
    const dark = await render(markdown);
    const light = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        await renderArticle(markdown, { codeTheme: "github-light-default" })
      )
    );

    // Assert
    expect(dark).toContain("github-dark");
    expect(light).toContain("github-light-default");
  });
});
