import Link from "next/link";
import type { ReactElement } from "react";
import type { BlogPostMeta } from "@/lib/blog/types";
import styles from "./index.module.css";
import { PostIcon } from "./post-icon";

/** A developer article in the list: they have no covers. */
export const DeveloperRow = ({
  post,
  meta,
}: {
  post: BlogPostMeta;
  meta: string;
}): ReactElement => (
  <Link className={styles.row} href={`/blog/${post.slug}`}>
    <span className={styles.tile}>
      <PostIcon size={22} title={post.frontmatter.title} />
    </span>
    <h3>{post.frontmatter.title}</h3>
    <p className={styles.meta}>{meta}</p>
  </Link>
);
