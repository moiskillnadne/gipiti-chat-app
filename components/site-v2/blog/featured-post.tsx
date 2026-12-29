import Link from "next/link";
import type { ReactElement } from "react";
import { PostCover } from "@/components/blog/post-cover";
import type { BlogPostMeta } from "@/lib/blog/types";
import styles from "./index.module.css";

type FeaturedPostProps = {
  post: BlogPostMeta;
  badge: string;
  meta: string;
};

/** The large card at the top of `/blog`. */
export const FeaturedPost = ({
  post,
  badge,
  meta,
}: FeaturedPostProps): ReactElement => {
  const { frontmatter, slug } = post;

  return (
    <Link className={styles.featured} href={`/blog/${slug}`}>
      <PostCover
        frontmatter={frontmatter}
        isPriority
        shape={styles.featuredCover}
        sizes="(max-width: 1000px) calc(100vw - 32px), 640px"
      />
      <div>
        <h2>{frontmatter.title}</h2>
        <p className={styles.excerpt}>
          {frontmatter.excerpt ?? frontmatter.description}
        </p>
        <p className={styles.meta}>
          {badge} · {frontmatter.category} · {meta}
        </p>
      </div>
    </Link>
  );
};
