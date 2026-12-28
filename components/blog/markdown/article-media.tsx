import Image from "next/image";
import type { ComponentProps, ReactElement } from "react";
import { DemoVideo } from "@/components/blog/demo-video";
import { cn } from "@/lib/utils";
import { type NodeProps, readData } from "./element-data";
import {
  ALLOWED_IMAGE_PREFIXES,
  resolveAllowedLink,
  resolveAllowedUrl,
} from "./url-rules";

// The column is 720px with 24px of padding on each side (`article.css`).
const BODY_IMAGE_SIZES = "(max-width: 720px) calc(100vw - 48px), 672px";
const BODY_IMAGE_CLASS = "max-w-full rounded-lg";

export const ArticleLink = ({
  node,
  href,
  className,
  children,
  ...props
}: ComponentProps<"a"> & NodeProps): ReactElement => {
  // A link inside the article (a footnote) stays on the page.
  const written = node?.properties.href;
  const isInPage = typeof written === "string" && written.startsWith("#");
  const allowedHref = isInPage ? written : resolveAllowedLink(href);

  if (allowedHref === null) {
    return (
      <span className="text-gray-500" title={`Blocked URL: ${href}`}>
        {children} [blocked]
      </span>
    );
  }

  return (
    <a
      className={cn(
        "wrap-anywhere font-medium text-primary underline",
        className
      )}
      data-streamdown="link"
      {...props}
      href={allowedHref}
      rel={isInPage ? undefined : "noopener noreferrer"}
      target={isInPage ? undefined : "_blank"}
    >
      {children}
    </a>
  );
};

export const ArticleImage = ({
  node,
  src,
  alt,
  title,
}: ComponentProps<"img"> & NodeProps): ReactElement => {
  const allowedSrc = resolveAllowedUrl(src, ALLOWED_IMAGE_PREFIXES);

  if (allowedSrc === null) {
    return (
      <span className="inline-block rounded bg-gray-200 px-3 py-1 text-gray-600 text-sm dark:bg-gray-700 dark:text-gray-400">
        [Image blocked: {alt || "No description"}]
      </span>
    );
  }

  const { imageSize } = readData(node);

  if (imageSize) {
    return (
      <Image
        alt={alt ?? ""}
        className={BODY_IMAGE_CLASS}
        height={imageSize.height}
        sizes={BODY_IMAGE_SIZES}
        src={allowedSrc}
        title={title}
        width={imageSize.width}
      />
    );
  }

  return (
    // biome-ignore lint/performance/noImgElement: a file of unknown size (the author preview, or outside public/images/blog)
    // biome-ignore lint/nursery/useImageSize: the size is unknown here
    <img
      alt={alt ?? ""}
      className={BODY_IMAGE_CLASS}
      decoding="async"
      loading="lazy"
      src={allowedSrc}
      title={title}
    />
  );
};

export const ArticleVideo = ({
  src,
  poster,
}: ComponentProps<"video">): ReactElement | null => {
  const allowedSrc = resolveAllowedUrl(src, ALLOWED_IMAGE_PREFIXES);

  if (allowedSrc === null) {
    return null;
  }

  return (
    <DemoVideo
      poster={resolveAllowedUrl(poster, ALLOWED_IMAGE_PREFIXES) ?? undefined}
      src={allowedSrc}
    />
  );
};
