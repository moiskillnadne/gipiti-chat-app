"use client";

import type { ComponentProps, ReactNode } from "react";
import type { BundledTheme } from "shiki";
import { Response } from "@/components/elements/response";

type ArticleContentProps = {
  content: string;
};

type ArticleImageProps = ComponentProps<"img">;
type ArticleVideoProps = ComponentProps<"video">;

/**
 * The blog renders Markdown from an external author. `Response` cleans the HTML
 * of every text; the tightened link/image prefixes add URL-level protection
 * (no `data:`/`javascript:`).
 */
const ALLOWED_IMAGE_PREFIXES = ["/", "https://gipiti.ru/"];
const ALLOWED_LINK_PREFIXES = ["/", "https://", "mailto:"];

const isAllowedImageSrc = (src: string): boolean =>
  ALLOWED_IMAGE_PREFIXES.some((prefix) => src.startsWith(prefix));

/**
 * Renders article body images as plain, static `<img>` elements — without
 * Streamdown's hover overlay and download button. The src is re-validated
 * against the allowed prefixes here (fail closed), so an external author still
 * cannot embed a remote/tracking image even though this replaces Streamdown's
 * own (URL-hardened) image renderer.
 */
const ArticleImage = ({ src, alt, title }: ArticleImageProps): ReactNode => {
  if (typeof src !== "string" || !isAllowedImageSrc(src)) {
    return null;
  }

  return (
    // biome-ignore lint/performance/noImgElement: a plain <img> intentionally avoids Streamdown's download overlay
    // biome-ignore lint/nursery/useImageSize: markdown body images have no known intrinsic dimensions
    <img
      alt={alt ?? ""}
      decoding="async"
      loading="lazy"
      src={src}
      title={title}
    />
  );
};

/**
 * Renders a usage-demo `<video>` as a muted, looping, autoplaying clip (a
 * lightweight GIF replacement). `src` and `poster` are re-validated against the
 * allowed local prefixes here (fail closed), so an author cannot point the tag
 * at a remote/tracking URL even though the HTML schema permits the tag.
 */
const ArticleVideo = ({ src, poster }: ArticleVideoProps): ReactNode => {
  if (typeof src !== "string" || !isAllowedImageSrc(src)) {
    return null;
  }

  const safePoster =
    typeof poster === "string" && isAllowedImageSrc(poster)
      ? poster
      : undefined;

  return (
    <video
      autoPlay
      controls
      loop
      muted
      playsInline
      poster={safePoster}
      preload="metadata"
      src={src}
    />
  );
};

type ArticleTableProps = Pick<ComponentProps<"table">, "children">;
type ArticleTableSectionProps = Pick<ComponentProps<"tbody">, "children">;
type ArticleTableRowProps = Pick<ComponentProps<"tr">, "children">;
type ArticleTableCellProps = Pick<ComponentProps<"td">, "children" | "style">;

/**
 * Tables are rendered as plain elements styled by `article.css`. Streamdown's
 * own table brings the app's light `bg-muted` fills (grey on the dark blog) and
 * copy/download buttons, so every table part is replaced here. Only `children`
 * and the column alignment (`style`) are taken from the Markdown.
 */
const ArticleTable = ({ children }: ArticleTableProps): ReactNode => (
  <div className="article-table">
    <table>{children}</table>
  </div>
);

const ArticleTableHead = ({
  children,
}: ArticleTableSectionProps): ReactNode => <thead>{children}</thead>;

const ArticleTableBody = ({
  children,
}: ArticleTableSectionProps): ReactNode => <tbody>{children}</tbody>;

const ArticleTableRow = ({ children }: ArticleTableRowProps): ReactNode => (
  <tr>{children}</tr>
);

const ArticleTableHeaderCell = ({
  children,
  style,
}: ArticleTableCellProps): ReactNode => (
  <th scope="col" style={style}>
    {children}
  </th>
);

const ArticleTableCell = ({
  children,
  style,
}: ArticleTableCellProps): ReactNode => <td style={style}>{children}</td>;

const ARTICLE_COMPONENTS = {
  img: ArticleImage,
  video: ArticleVideo,
  table: ArticleTable,
  thead: ArticleTableHead,
  tbody: ArticleTableBody,
  tr: ArticleTableRow,
  th: ArticleTableHeaderCell,
  td: ArticleTableCell,
};
// Force a dark Shiki theme for both color schemes — the blog is always dark.
const SHIKI_THEME: [BundledTheme, BundledTheme] = [
  "github-dark",
  "github-dark",
];

/**
 * The single Markdown renderer shared by the production article page and the
 * author preview tool. Because both import this component, their output is
 * byte-identical (same plugins, highlighting, security posture).
 */
export const ArticleContent = ({ content }: ArticleContentProps) => (
  <div className="article-body">
    <Response
      allowedImagePrefixes={ALLOWED_IMAGE_PREFIXES}
      allowedLinkPrefixes={ALLOWED_LINK_PREFIXES}
      components={ARTICLE_COMPONENTS}
      defaultOrigin="https://gipiti.ru"
      isVideoAllowed
      parseIncompleteMarkdown={false}
      shikiTheme={SHIKI_THEME}
    >
      {content}
    </Response>
  </div>
);
