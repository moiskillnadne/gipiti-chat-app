import type { Element } from "hast";

export type ImageSize = { width: number; height: number };

export type CodeBlockData = {
  code: string;
  language: string;
  highlightedHtml: string;
  downloadLabel: string;
  copyLabel: string;
};

/** What the preparation step leaves on an element for its component. */
export type ArticleElementData = {
  imageSize?: ImageSize;
  codeBlock?: CodeBlockData;
};

/** The prop every component of the renderer gets besides the element's own. */
export type NodeProps = { node?: Element };

export const readData = (node: Element | undefined): ArticleElementData =>
  (node?.data ?? {}) as ArticleElementData;
