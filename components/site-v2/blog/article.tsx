import Link from "next/link";
import type { ReactElement } from "react";
import {
  listArticleHeadings,
  renderArticle,
} from "@/components/blog/markdown/render-article";
import { PostCover } from "@/components/blog/post-cover";
import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { PageHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { readImageSize } from "@/lib/blog/image-size";
import { blogSiteCopy } from "@/lib/blog/site-v2-copy";
import type { BlogPost } from "@/lib/blog/types";
import { getTranslations } from "@/lib/i18n/translate";
import styles from "./article.module.css";
import body from "./article-body.module.css";
import { formatPostMeta } from "./post-meta";
import { TableOfContents } from "./table-of-contents";

/** The article itself: trail, heading, cover, contents, body and tags. */
export const Article = async ({
  post,
}: {
  post: BlogPost;
}): Promise<ReactElement> => {
  const t = await getTranslations("blog");
  const { frontmatter, content } = post;
  const [headings, rendered] = await Promise.all([
    listArticleHeadings(content),
    renderArticle(content, {
      resolveImageSize: readImageSize,
      codeTheme: "github-light-default",
      hasHeadingIds: true,
    }),
  ]);

  return (
    <article data-section="article">
      <Breadcrumbs
        items={[
          ...(IS_BLOG_INDEX_ENABLED ? [{ label: "Блог", href: "/blog" }] : []),
          { label: frontmatter.category },
        ]}
      />
      <header className={`${shared.wrap} ${styles.head}`}>
        <PageHeading
          isUnderBreadcrumbs
          lead={frontmatter.description}
          title={frontmatter.title}
        />
        <p className={styles.meta}>
          {formatPostMeta(post, {
            reading: t("article.readingFull"),
            updated: t("article.updated"),
          })}
        </p>
      </header>

      {frontmatter.coverImage ? (
        <div className={shared.wrap}>
          <PostCover
            frontmatter={frontmatter}
            isPriority
            shape={styles.cover}
            sizes="(max-width: 1184px) calc(100vw - 32px), 1120px"
          />
        </div>
      ) : null}

      <div className={`${shared.wrap} ${styles.columns}`}>
        <TableOfContents
          headings={headings}
          label={blogSiteCopy.contentsLabel}
        />
        <div className={styles.text}>
          <div className={body.body}>{rendered}</div>
          {frontmatter.tags.length > 0 ? (
            <ul className={styles.tags}>
              {frontmatter.tags.map((tag) => (
                <li key={tag}>#{tag}</li>
              ))}
            </ul>
          ) : null}
          <Link
            className={shared.textLink}
            href={IS_BLOG_INDEX_ENABLED ? "/blog" : "/"}
          >
            <span aria-hidden="true">←</span>
            {IS_BLOG_INDEX_ENABLED
              ? t("article.backToBlog")
              : t("article.backToHome")}
          </Link>
        </div>
      </div>
    </article>
  );
};
