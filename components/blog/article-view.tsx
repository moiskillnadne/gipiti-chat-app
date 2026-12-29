import type { ReactNode } from "react";
import { formatRussianDate } from "@/lib/blog/format";
import type { BlogFrontmatter } from "@/lib/blog/schema";
import { BlogImage } from "./blog-image";

type ArticleViewProps = {
  frontmatter: BlogFrontmatter;
  /** The rendered article body (server on the page, browser in the preview). */
  children: ReactNode;
  readingTimeMinutes: number;
  /** e.g. "мин чтения" */
  readingLabel: string;
  /** e.g. "Обновлено" */
  updatedLabel: string;
};

/**
 * The full article layout (header, byline, cover, body, tags) shared by the
 * production `/blog/[slug]` page and the author preview pane, so the preview is
 * identical to what ships — header chrome included, not just the Markdown body.
 */
export const ArticleView = ({
  frontmatter,
  children,
  readingTimeMinutes,
  readingLabel,
  updatedLabel,
}: ArticleViewProps) => {
  return (
    <article data-section="article">
      <div className="article-top">
        <div className="article-head">
          <div className="head-kicker">
            <span className="kicker">{frontmatter.category}</span>
          </div>
          <h1 className="article-title">{frontmatter.title}</h1>
          <p className="article-dek">{frontmatter.description}</p>
          <div className="byline">
            <time dateTime={frontmatter.date}>
              {formatRussianDate(frontmatter.date)}
            </time>
            {frontmatter.updated && frontmatter.updated !== frontmatter.date ? (
              <>
                <span className="byline-sep">·</span>
                <span>
                  {updatedLabel}{" "}
                  <time dateTime={frontmatter.updated}>
                    {formatRussianDate(frontmatter.updated)}
                  </time>
                </span>
              </>
            ) : null}
            <span className="byline-sep">·</span>
            <span>
              {readingTimeMinutes} {readingLabel}
            </span>
          </div>
        </div>
      </div>

      {frontmatter.coverImage ? (
        <div className="cover">
          <BlogImage
            alt={frontmatter.title}
            isPriority
            shape="cmedia"
            sizes="(max-width: 1000px) calc(100vw - 48px), 952px"
            src={frontmatter.coverImage}
          />
        </div>
      ) : null}

      <div className="article-column">{children}</div>

      {frontmatter.tags.length > 0 ? (
        <div className="article-tags">
          {frontmatter.tags.map((tag) => (
            <span className="article-tag" key={tag}>
              #{tag}
            </span>
          ))}
        </div>
      ) : null}
    </article>
  );
};
