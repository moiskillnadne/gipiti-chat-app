import type { BlogPostMeta } from "@/lib/blog/types";
import { BlogImage } from "./blog-image";

type PostCoverProps = {
  frontmatter: BlogPostMeta["frontmatter"];
  sizes: string;
  shape: string;
  isPriority?: boolean;
};

/**
 * The cover of an article, named by its title. It lives here and not beside its
 * callers, because an article's title is our own text, not a user's.
 */
export const PostCover = ({ frontmatter, ...image }: PostCoverProps) => (
  <BlogImage alt={frontmatter.title} src={frontmatter.coverImage} {...image} />
);
