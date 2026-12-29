import { DEVELOPERS_BLOG_CATEGORY, getModifiedDate } from "./schema";
import type { BlogPostMeta } from "./types";

export type BlogIndexLayout = {
  featured: BlogPostMeta | null;
  cards: BlogPostMeta[];
  developerPosts: BlogPostMeta[];
};

const isDeveloperPost = (post: BlogPostMeta): boolean =>
  post.frontmatter.category === DEVELOPERS_BLOG_CATEGORY;

/**
 * How the new `/blog` places the posts (given newest first). The large card is
 * the most recently written or updated article with a cover; the developer
 * articles, which have none, form a list of their own.
 */
export const arrangeBlogIndex = (posts: BlogPostMeta[]): BlogIndexLayout => {
  const featured =
    posts
      .filter((post) => !isDeveloperPost(post) && post.frontmatter.coverImage)
      .sort((left, right) =>
        getModifiedDate(right.frontmatter).localeCompare(
          getModifiedDate(left.frontmatter)
        )
      )
      .at(0) ??
    posts.at(0) ??
    null;
  const rest = posts.filter((post) => post !== featured);

  return {
    featured,
    cards: rest.filter((post) => !isDeveloperPost(post)),
    developerPosts: rest.filter(isDeveloperPost),
  };
};
