import { describe, expect, it } from "vitest";
import type { BlogCategory } from "../categories";
import { pickRelatedPosts } from "../related-posts";
import type { BlogPostMeta } from "../types";

const makePost = (
  slug: string,
  overrides: {
    tags?: string[];
    category?: BlogCategory;
    date?: string;
  } = {}
): BlogPostMeta => ({
  slug,
  readingTimeMinutes: 3,
  frontmatter: {
    title: slug,
    description: slug,
    slug,
    date: overrides.date ?? "2026-01-01",
    category: overrides.category ?? "Гайды",
    tags: overrides.tags ?? [],
    published: true,
  },
});

describe("pickRelatedPosts", () => {
  it("never returns the current post", () => {
    const current = makePost("a");
    const result = pickRelatedPosts(current, [current, makePost("b")]);
    expect(result.map((post) => post.slug)).toEqual(["b"]);
  });

  it("ranks more shared tags first, ignoring case", () => {
    const current = makePost("a", { tags: ["API", "gpt"] });
    const one = makePost("one", { tags: ["api"] });
    const two = makePost("two", { tags: ["Api", "GPT"], category: "Анонсы" });
    const result = pickRelatedPosts(current, [one, two]);
    expect(result.map((post) => post.slug)).toEqual(["two", "one"]);
  });

  it("prefers the same category on equal tags", () => {
    const current = makePost("a", { category: "Гайды" });
    const other = makePost("other", { category: "Анонсы", date: "2026-05-01" });
    const same = makePost("same", { category: "Гайды", date: "2026-02-01" });
    const result = pickRelatedPosts(current, [other, same]);
    expect(result.map((post) => post.slug)).toEqual(["same", "other"]);
  });

  it("prefers the newer date, then the slug", () => {
    const current = makePost("a");
    const older = makePost("older", { date: "2026-01-01" });
    const newerB = makePost("b", { date: "2026-03-01" });
    const newerA = makePost("c", { date: "2026-03-01" });
    const result = pickRelatedPosts(current, [older, newerA, newerB]);
    expect(result.map((post) => post.slug)).toEqual(["b", "c", "older"]);
  });

  it("respects the limit", () => {
    const current = makePost("a");
    const posts = ["b", "c", "d", "e"].map((slug) => makePost(slug));
    expect(pickRelatedPosts(current, posts, 2)).toHaveLength(2);
    expect(pickRelatedPosts(current, posts)).toHaveLength(3);
  });
});
