import { describe, expect, it } from "vitest";
import { arrangeBlogIndex } from "../index-layout";
import { findPostProvider } from "../post-provider";
import type { BlogPostMeta } from "../types";

const buildPost = (
  slug: string,
  overrides: Partial<BlogPostMeta["frontmatter"]> = {}
): BlogPostMeta => ({
  slug,
  readingTimeMinutes: 1,
  frontmatter: {
    title: slug,
    description: slug,
    slug,
    date: "2026-01-01",
    category: "Гайды",
    tags: [],
    published: true,
    coverImage: "/images/blog/cover.png",
    ...overrides,
  },
});

const slugs = (posts: BlogPostMeta[]): string[] =>
  posts.map((post) => post.slug);

describe("arrangeBlogIndex", () => {
  it("features the latest updated article that has a cover", () => {
    const posts = [
      buildPost("api", {
        category: "Разработчикам",
        date: "2026-12-11",
        coverImage: undefined,
      }),
      buildPost("older"),
      buildPost("updated", { updated: "2026-12-27" }),
    ];

    const { featured, cards, developerPosts } = arrangeBlogIndex(posts);

    expect(featured?.slug).toBe("updated");
    expect(slugs(cards)).toEqual(["older"]);
    expect(slugs(developerPosts)).toEqual(["api"]);
  });

  it("features the newest post when none has a cover", () => {
    const posts = [
      buildPost("first", { coverImage: undefined }),
      buildPost("second", { coverImage: undefined }),
    ];

    const { featured, cards } = arrangeBlogIndex(posts);

    expect(featured?.slug).toBe("first");
    expect(slugs(cards)).toEqual(["second"]);
  });

  it("has no featured post in an empty blog", () => {
    expect(arrangeBlogIndex([]).featured).toBeNull();
  });
});

describe("findPostProvider", () => {
  it("reads the maker from a title and ignores a look-alike name", () => {
    expect(findPostProvider("Claude API в России")).toBe("anthropic");
    expect(findPostProvider("Аналог OpenRouter в России")).toBeNull();
  });
});
