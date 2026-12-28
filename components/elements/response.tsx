"use client";

import { type ComponentProps, memo, type ReactNode } from "react";
import { Streamdown } from "streamdown";
import { useBlobReadUrl } from "@/contexts/blob-read-context";
import {
  useAreExternalImagesBlocked,
  useIsImageShown,
} from "@/contexts/external-images-context";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";
import { fitDiagramFrames } from "./diagram-frames";
import { hideReasoning } from "./hide-reasoning";
import { useMediaLightbox } from "./media-lightbox-provider";
import {
  ARTICLE_REHYPE_PLUGINS,
  MESSAGE_REHYPE_PLUGINS,
  MESSAGE_REMARK_PLUGINS,
  NO_DIAGRAM_REHYPE_PLUGINS,
} from "./message-markup-plugins";

type ResponseProps = Omit<
  ComponentProps<typeof Streamdown>,
  "rehypePlugins" | "remarkPlugins"
> & {
  /** Lets the text use `<video>`; only the blog does. */
  isVideoAllowed?: boolean;
};

/**
 * Minimal shape of the hast node react-markdown passes to custom components.
 * Only the fields the paragraph-unwrap logic reads are modeled.
 */
type MarkdownHastNode = {
  type: string;
  tagName?: string;
  value?: string;
  children?: MarkdownHastNode[];
};

type MarkdownParagraphProps = ComponentProps<"p"> & {
  node?: MarkdownHastNode;
};

type MarkdownLinkProps = ComponentProps<"a"> & {
  node?: { properties?: { href?: unknown } };
};

type MarkdownImageProps = ComponentProps<"img"> & {
  node?: MarkdownHastNode;
};

const isWhitespaceTextNode = (node: MarkdownHastNode): boolean =>
  node.type === "text" && (node.value ?? "").trim().length === 0;

/**
 * True when a paragraph's only meaningful children are images (whitespace text
 * nodes are ignored). Mirrors rehype-unwrap-images' unwrap condition.
 */
const containsOnlyImages = (node: MarkdownHastNode | undefined): boolean => {
  const children = node?.children;

  if (!children?.length) {
    return false;
  }

  let hasImage = false;

  for (const child of children) {
    if (child.type === "element" && child.tagName === "img") {
      hasImage = true;
      continue;
    }

    if (isWhitespaceTextNode(child)) {
      continue;
    }

    return false;
  }

  return hasImage;
};

/**
 * Markdown parses a standalone image into a paragraph. Unwrap image-only
 * paragraphs so the image renders at the block level (it used to be wrapped in
 * a `<div>`, which is invalid inside `<p>`); everything else stays a normal
 * paragraph.
 */
const MarkdownParagraph = ({
  node,
  children,
  ...props
}: MarkdownParagraphProps): ReactNode => {
  if (containsOnlyImages(node)) {
    return <>{children}</>;
  }

  return <p {...props}>{children}</p>;
};

/**
 * A link as Streamdown draws it, except that a link inside the message (a
 * footnote) stays on the page: the URL hardening would turn `#note` into an
 * address on `defaultOrigin`.
 */
const MarkdownLink = ({
  node,
  href,
  className,
  children,
  ...props
}: MarkdownLinkProps): ReactNode => {
  const written = node?.properties?.href;
  const isInPage = typeof written === "string" && written.startsWith("#");

  return (
    <a
      className={cn(
        "wrap-anywhere font-medium text-primary underline",
        className
      )}
      data-streamdown="link"
      {...props}
      href={isInPage ? written : href}
      rel={isInPage ? undefined : "noopener noreferrer"}
      target={isInPage ? undefined : "_blank"}
    >
      {children}
    </a>
  );
};

/**
 * Markdown image that opens the fullscreen lightbox on click. Replaces
 * Streamdown's default renderer (hover overlay + download button) — download
 * now lives in the lightbox. Renders a plain image outside a lightbox provider.
 */
const MarkdownImage = ({
  node: _node,
  src,
  alt,
  className,
  ...props
}: MarkdownImageProps): ReactNode => {
  const t = useTranslations("chat.media");
  const lightbox = useMediaLightbox();
  const toReadUrl = useBlobReadUrl();
  const isImageShown = useIsImageShown();
  const imageClassName = cn("max-w-full rounded-lg", className);

  if (typeof src !== "string" || !src) {
    return null;
  }

  if (!isImageShown(src)) {
    return (
      <span className="text-[13px] text-ink-3">{t("externalImageHidden")}</span>
    );
  }

  const image = (
    // biome-ignore lint/performance/noImgElement: arbitrary markdown image URL, no Next loader
    // biome-ignore lint/nursery/useImageSize: dimensions unknown
    <img
      alt={alt ?? ""}
      className={imageClassName}
      src={toReadUrl(src)}
      {...props}
    />
  );

  if (!lightbox) {
    return image;
  }

  return (
    <button
      aria-label={t("openImage")}
      className="my-4 block max-w-full cursor-zoom-in"
      onClick={() =>
        lightbox.openMedia(src, { mediaType: "image", prompt: alt })
      }
      type="button"
    >
      {image}
    </button>
  );
};

/**
 * A diagram is drawn inside a sandboxed frame, so that the styles it declares
 * stay in it.
 */
const MERMAID_CONFIG: ResponseProps["mermaidConfig"] = {
  securityLevel: "sandbox",
};

export const Response = memo(
  ({
    children,
    className,
    components,
    isVideoAllowed,
    ...props
  }: ResponseProps) => {
    const areExternalImagesBlocked = useAreExternalImagesBlocked();
    let rehypePlugins = isVideoAllowed
      ? ARTICLE_REHYPE_PLUGINS
      : MESSAGE_REHYPE_PLUGINS;

    if (areExternalImagesBlocked) {
      rehypePlugins = NO_DIAGRAM_REHYPE_PLUGINS;
    }

    const text =
      typeof children === "string" ? hideReasoning(children) : children;
    const hasDiagram = typeof text === "string" && text.includes("mermaid");

    return (
      <Streamdown
        className={cn(
          "size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_code]:whitespace-pre-wrap [&_code]:break-words [&_pre]:max-w-full [&_pre]:overflow-x-auto",
          className
        )}
        components={
          {
            a: MarkdownLink,
            ...(components as Record<string, unknown>),
            p: MarkdownParagraph,
            img: MarkdownImage,
          } as ResponseProps["components"]
        }
        defaultOrigin="https://app"
        {...props}
        mermaidConfig={MERMAID_CONFIG}
        // Streamdown hands it on to its root element.
        {...(hasDiagram && { ref: fitDiagramFrames })}
        rehypePlugins={rehypePlugins}
        remarkPlugins={MESSAGE_REMARK_PLUGINS}
      >
        {text}
      </Streamdown>
    );
  },
  (prevProps, nextProps) => prevProps.children === nextProps.children
);

Response.displayName = "Response";
