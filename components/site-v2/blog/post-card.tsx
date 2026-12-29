import Link from "next/link";
import type { ReactElement } from "react";
import { PostCover } from "@/components/blog/post-cover";
import type { BlogPostMeta } from "@/lib/blog/types";
import styles from "./index.module.css";

export const PostCard = ({
  post,
  meta,
}: {
  post: BlogPostMeta;
  meta: string;
}): ReactElement => (
  <Link className={styles.card} href={`/blog/${post.slug}`}>
    <PostCover
      frontmatter={post.frontmatter}
      shape={styles.cardCover}
      sizes="(max-width: 760px) calc(100vw - 32px), (max-width: 1000px) 50vw, 360px"
    />
    <h3>{post.frontmatter.title}</h3>
    <p className={styles.excerpt}>
      {post.frontmatter.excerpt ?? post.frontmatter.description}
    </p>
    <p className={styles.meta}>
      {post.frontmatter.category} · {meta}
    </p>
  </Link>
);
