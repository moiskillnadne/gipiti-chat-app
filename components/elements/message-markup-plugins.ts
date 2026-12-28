import type { ComponentProps } from "react";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { type Options } from "rehype-sanitize";
import type { Streamdown } from "streamdown";

import {
  ARTICLE_HTML_SCHEMA,
  MESSAGE_HTML_SCHEMA,
} from "./message-html-schema";

/**
 * Streamdown runs `rehype-raw`, then KaTeX, then the caller's plugins. The
 * markup has to be cleaned before KaTeX, whose output relies on `style`. So a
 * remark plugin renames the math classes, which makes Streamdown's KaTeX step
 * skip them, and KaTeX runs here, after the cleaning.
 */

type StreamdownProps = ComponentProps<typeof Streamdown>;

type ElementProperties = { className?: unknown };

type TreeNode = {
  type: string;
  lang?: string | null;
  data?: { hProperties?: ElementProperties; hChildren?: TreeNode[] };
  properties?: ElementProperties;
  children?: TreeNode[];
};

// The `language-` prefix is what the schema keeps on a `code` element.
const INLINE_MATH_MARKER = "language-message-math-inline";
const DISPLAY_MATH_MARKER = "language-message-math-display";

/** Wider than any formula needs; stops one from covering the page. */
const KATEX_MAX_SIZE_EM = 50;

const FOOTNOTE_ID_PREFIX = "user-content-";

const STREAMDOWN_LANGUAGE = /language-([^\s]+)/;

const visitTree = (
  node: TreeNode,
  change: (target: TreeNode) => void
): void => {
  change(node);

  for (const child of node.children ?? []) {
    visitTree(child, change);
  }
};

const markMathNode = (node: TreeNode): void => {
  if (node.type === "inlineMath" && node.data?.hProperties) {
    node.data.hProperties.className = [INLINE_MATH_MARKER];
  }

  const displayCode =
    node.type === "math" ? node.data?.hChildren?.[0] : undefined;

  if (displayCode?.properties) {
    displayCode.properties.className = [DISPLAY_MATH_MARKER];
  }

  // A fenced block with the `math` language is a formula too.
  if (node.type === "code" && node.lang === "math") {
    node.data = { hProperties: { className: [DISPLAY_MATH_MARKER] } };
  }
};

const remarkMarkMath = () => (tree: TreeNode) => visitTree(tree, markMathNode);

const restoreMathNode = (node: TreeNode): void => {
  const className = node.properties?.className;

  if (!(node.properties && Array.isArray(className))) {
    return;
  }

  if (className.includes(INLINE_MATH_MARKER)) {
    node.properties.className = ["language-math", "math-inline"];
  }

  if (className.includes(DISPLAY_MATH_MARKER)) {
    node.properties.className = ["language-math", "math-display"];
  }
};

const rehypeRestoreMath = () => (tree: TreeNode) =>
  visitTree(tree, restoreMathNode);

/**
 * A diagram loads the pictures named in its labels, past the image component.
 * Where pictures from other sites are hidden, it is shown as its source.
 */
const rehypeShowDiagramSource = () => (tree: TreeNode) =>
  visitTree(tree, (node) => {
    const className = node.properties?.className;

    if (node.properties && Array.isArray(className)) {
      // Read the language exactly as Streamdown does.
      const language = STREAMDOWN_LANGUAGE.exec(className.join(" "))?.[1];

      if (language === "mermaid") {
        node.properties.className = ["language-text"];
      }
    }
  });

/**
 * Footnote ids arrive with the prefix the sanitizer adds to every id. Taking
 * it off first keeps one prefix, so the footnote links still find them.
 */
const rehypeUnprefixIds = () => (tree: TreeNode) =>
  visitTree(tree, (node) => {
    const properties = node.properties as { id?: unknown } | undefined;

    if (
      typeof properties?.id === "string" &&
      properties.id.startsWith(FOOTNOTE_ID_PREFIX)
    ) {
      properties.id = properties.id.slice(FOOTNOTE_ID_PREFIX.length);
    }
  });

const createRehypePlugins = (
  schema: Options
): StreamdownProps["rehypePlugins"] => [
  rehypeUnprefixIds,
  [rehypeSanitize, schema],
  rehypeRestoreMath,
  [
    rehypeKatex,
    {
      errorColor: "var(--color-muted-foreground)",
      maxSize: KATEX_MAX_SIZE_EM,
    },
  ],
];

// Constants: a streaming answer renders many times a second.
export const MESSAGE_REHYPE_PLUGINS = createRehypePlugins(MESSAGE_HTML_SCHEMA);
export const ARTICLE_REHYPE_PLUGINS = createRehypePlugins(ARTICLE_HTML_SCHEMA);
export const NO_DIAGRAM_REHYPE_PLUGINS: StreamdownProps["rehypePlugins"] = [
  ...(MESSAGE_REHYPE_PLUGINS ?? []),
  rehypeShowDiagramSource,
];
export const MESSAGE_REMARK_PLUGINS: StreamdownProps["remarkPlugins"] = [
  remarkMarkMath,
];
