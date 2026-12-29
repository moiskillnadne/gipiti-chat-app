import Link from "next/link";
import type { BlogPostMeta } from "@/lib/blog/types";

type RelatedPostsProps = {
  posts: BlogPostMeta[];
  /** Section heading, e.g. "Читайте также" */
  heading: string;
  /** e.g. "мин чтения" */
  readingLabel: string;
};

/** Links to other articles under a post. Renders nothing for an empty list. */
export const RelatedPosts = ({
  posts,
  heading,
  readingLabel,
}: RelatedPostsProps) => {
  if (posts.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="related-posts-heading"
      className="related"
      data-section="related"
    >
      <h2 id="related-posts-heading">{heading}</h2>
      <ul className="related-list">
        {posts.map(({ slug, frontmatter, readingTimeMinutes }) => (
          <li key={slug}>
            <Link className="related-card" href={`/blog/${slug}`}>
              {/* Title first in the DOM so the link's name starts with it;
                  CSS shows the meta line above. */}
              <span className="related-title">{frontmatter.title}</span>
              <span className="related-meta">
                <span>{frontmatter.category}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {readingTimeMinutes} {readingLabel}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
