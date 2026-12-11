import type { BlogPostMeta } from "./types";

const DEFAULT_RELATED_LIMIT = 3;

const countSharedTags = (
  currentTags: ReadonlySet<string>,
  candidateTags: readonly string[]
): number =>
  new Set(
    candidateTags
      .map((tag) => tag.toLowerCase())
      .filter((tag) => currentTags.has(tag))
  ).size;

/**
 * Picks posts related to the current one. Ranking: more shared tags (case-insensitive),
 * then the same category, then the newer date, then the slug for a stable order.
 * The current post is never returned.
 */
export const pickRelatedPosts = (
  current: Pick<BlogPostMeta, "slug" | "frontmatter">,
  posts: BlogPostMeta[],
  limit = DEFAULT_RELATED_LIMIT
): BlogPostMeta[] => {
  const currentTags = new Set(
    current.frontmatter.tags.map((tag) => tag.toLowerCase())
  );

  return posts
    .filter((post) => post.slug !== current.slug)
    .map((post) => ({
      post,
      sharedTags: countSharedTags(currentTags, post.frontmatter.tags),
      isSameCategory:
        post.frontmatter.category === current.frontmatter.category,
    }))
    .sort((a, b) => {
      if (a.sharedTags !== b.sharedTags) {
        return b.sharedTags - a.sharedTags;
      }
      if (a.isSameCategory !== b.isSameCategory) {
        return a.isSameCategory ? -1 : 1;
      }
      if (a.post.frontmatter.date !== b.post.frontmatter.date) {
        return a.post.frontmatter.date < b.post.frontmatter.date ? 1 : -1;
      }
      return a.post.slug.localeCompare(b.post.slug);
    })
    .slice(0, Math.max(0, limit))
    .map(({ post }) => post);
};
