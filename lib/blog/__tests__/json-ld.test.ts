import { describe, expect, it } from "vitest";
import {
  buildArticleBreadcrumbJsonLd,
  buildArticleJsonLd,
  buildBlogIndexJsonLd,
} from "../json-ld";
import type { BlogPostMeta } from "../types";

const makePost = (coverImage?: string, updated?: string): BlogPostMeta => ({
  slug: "my-post",
  readingTimeMinutes: 4,
  frontmatter: {
    title: "Заголовок",
    description: "Описание",
    slug: "my-post",
    date: "2026-01-01",
    updated,
    category: "Гайды",
    tags: ["a", "b"],
    published: true,
    coverImage,
  },
});

describe("buildArticleJsonLd", () => {
  it("uses the cover image when present", () => {
    const result = buildArticleJsonLd(makePost("/blog/x.png"));
    expect(result.image).toBe("https://gipiti.ru/blog/x.png");
    expect(result.keywords).toBe("a, b");
    expect(result.mainEntityOfPage).toBe("https://gipiti.ru/blog/my-post");
  });

  it("falls back to the site card without a cover", () => {
    expect(buildArticleJsonLd(makePost()).image).toBe(
      "https://gipiti.ru/opengraph-image"
    );
  });

  it("uses the updated date as dateModified", () => {
    expect(
      buildArticleJsonLd(makePost(undefined, "2026-02-02")).dateModified
    ).toBe("2026-02-02");
  });
});

describe("buildArticleBreadcrumbJsonLd", () => {
  it("lists home, blog and the article with consecutive positions", () => {
    const { itemListElement } = buildArticleBreadcrumbJsonLd(makePost(), true);
    expect(itemListElement.map((item) => item.position)).toEqual([1, 2, 3]);
    expect(itemListElement.map((item) => item.item)).toEqual([
      "https://gipiti.ru",
      "https://gipiti.ru/blog",
      "https://gipiti.ru/blog/my-post",
    ]);
  });

  it("skips the blog crumb while the index is disabled", () => {
    const { itemListElement } = buildArticleBreadcrumbJsonLd(makePost(), false);
    expect(itemListElement.map((item) => item.position)).toEqual([1, 2]);
    expect(itemListElement.map((item) => item.name)).toEqual([
      "Главная",
      "Заголовок",
    ]);
  });
});

describe("buildBlogIndexJsonLd", () => {
  it("describes every post as a BlogPosting", () => {
    const result = buildBlogIndexJsonLd([makePost(undefined, "2026-02-02")]);
    expect(result["@type"]).toBe("Blog");
    expect(result.url).toBe("https://gipiti.ru/blog");
    expect(result.blogPost).toEqual([
      {
        "@type": "BlogPosting",
        headline: "Заголовок",
        url: "https://gipiti.ru/blog/my-post",
        datePublished: "2026-01-01",
        dateModified: "2026-02-02",
      },
    ]);
  });
});
