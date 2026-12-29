import Link from "next/link";
import type { ReactElement } from "react";
import { PostCover } from "@/components/blog/post-cover";
import shared from "@/components/site-v2/shared.module.css";
import type { BlogPostMeta } from "@/lib/blog/types";
import { PostIcon } from "./post-icon";
import styles from "./related.module.css";

type RelatedPostsProps = {
  posts: BlogPostMeta[];
  heading: string;
  readingLabel: string;
};

export const RelatedPosts = ({
  posts,
  heading,
  readingLabel,
}: RelatedPostsProps): ReactElement | null =>
  posts.length === 0 ? null : (
    <section
      aria-labelledby="related-posts-heading"
      className={`${shared.wrap} ${styles.related}`}
      data-section="related"
    >
      <h2 id="related-posts-heading">{heading}</h2>
      <ul>
        {posts.map(({ slug, frontmatter, readingTimeMinutes }) => (
          <li key={slug}>
            <Link href={`/blog/${slug}`}>
              <span className={styles.picture}>
                {frontmatter.coverImage ? (
                  <PostCover
                    frontmatter={frontmatter}
                    shape={styles.cover}
                    sizes="(max-width: 760px) 92px, 360px"
                  />
                ) : (
                  <PostIcon size={28} title={frontmatter.title} />
                )}
              </span>
              <span>
                <h3>{frontmatter.title}</h3>
                <small>
                  {frontmatter.category} · {readingTimeMinutes} {readingLabel}
                </small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
