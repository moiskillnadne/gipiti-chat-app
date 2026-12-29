import type { ComponentProps } from "react";
import rehypeKatex from "rehype-katex";
import rehypeSanitize from "rehype-sanitize";
import type { Streamdown } from "streamdown";

import { MESSAGE_HTML_SCHEMA, rehypeUnprefixIds } from "./message-html-schema";

/**
 * Streamdown runs `rehype-raw`, then KaTeX, then the caller's plugins. The
 * markup has to be cleaned before KaTeX, whose output relies on `style`. So a
 * remark plugin renames the math classes, which makes Streamdown's KaTeX step
 * skip them, and KaTeX runs here, after the cleaning.
 */

type StreamdownProps = ComponentProps<typeof Streamdown>;

type ElementProperties = {
  className?: unknown;
  [name: string]: unknown;
};

type TreeNode = {
  type: string;
  tagName?: string;
  value?: string;
  lang?: string | null;
  data?: { hProperties?: ElementProperties; hChildren?: TreeNode[] };
  properties?: ElementProperties;
  children?: TreeNode[];
};

// The `language-` prefix is what the schema keeps on a `code` element.
const INLINE_MATH_MARKER = "language-message-math-inline";
const DISPLAY_MATH_MARKER = "language-message-math-display";

/** Attributes Webvisor sends as they are, whatever hides the element. */
const RAW_TEXT_PROPERTIES = [
  "abbr",
  "ariaDescription",
  "ariaLabel",
  "ariaRoleDescription",
  "ariaValueText",
  "cite",
  "itemProp",
  "label",
  "longDesc",
  "name",
  "placeholder",
  "poster",
  "prompt",
  "summary",
  "title",
  "value",
];

/** The number of a list item, which sets the list's numbering. */
const LIST_NUMBER = /^\d+$/;

/** The label the footnote step writes itself: numbers only. */
const FOOTNOTE_BACK_LABEL = /^Back to reference \d+(-\d+)?$/;

/** Streamdown's words for a link it refuses, without the address. */
const BLOCKED_LINK_HINT = "Blocked URL";
const BLOCKED_LINK_MARK = " [blocked]";

/** The base Streamdown resolves addresses against (`defaultOrigin`). */
const URL_BASE = "https://app";

/** Wider than any formula needs; stops one from covering the page. */
const KATEX_MAX_SIZE_EM = 50;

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

const isReadableUrl = (value: unknown): boolean =>
  typeof value === "string" && value !== "" && URL.canParse(value, URL_BASE);

/**
 * Streamdown names the address of a link it refuses in a `title`, so such a
 * link is drawn here, in the same way.
 */
const showBlockedLink = (node: TreeNode): void => {
  node.tagName = "span";
  node.properties = {
    className: ["text-gray-500"],
    title: BLOCKED_LINK_HINT,
  };
  node.children = [
    ...(node.children ?? []),
    { type: "text", value: BLOCKED_LINK_MARK },
  ];
};

const removeRawText = (node: TreeNode): void => {
  const { properties, tagName } = node;

  if (!properties) {
    return;
  }

  for (const name of RAW_TEXT_PROPERTIES) {
    const value = properties[name];
    const isFootnoteLabel =
      name === "ariaLabel" && FOOTNOTE_BACK_LABEL.test(String(value));

    const isListNumber =
      name === "value" && tagName === "li" && LIST_NUMBER.test(String(value));

    if (value !== undefined && !isFootnoteLabel && !isListNumber) {
      properties[name] = undefined;
    }
  }

  // An image's description goes on to the image component, which shows it as
  // text.
  if (tagName !== "img") {
    properties.alt = undefined;
  }

  if (tagName === "a" && !isReadableUrl(properties.href)) {
    showBlockedLink(node);
  }
};

/**
 * Takes the message's text out of attributes. It runs last, because KaTeX puts
 * a formula it cannot read into a `title`.
 */
const rehypeDropRawText = () => (tree: TreeNode) =>
  visitTree(tree, removeRawText);

// Constants: a streaming answer renders many times a second.
export const MESSAGE_REHYPE_PLUGINS: StreamdownProps["rehypePlugins"] = [
  rehypeUnprefixIds,
  [rehypeSanitize, MESSAGE_HTML_SCHEMA],
  rehypeRestoreMath,
  [
    rehypeKatex,
    {
      errorColor: "var(--color-muted-foreground)",
      maxSize: KATEX_MAX_SIZE_EM,
    },
  ],
  rehypeDropRawText,
];
export const NO_DIAGRAM_REHYPE_PLUGINS: StreamdownProps["rehypePlugins"] = [
  ...(MESSAGE_REHYPE_PLUGINS ?? []),
  rehypeShowDiagramSource,
];
export const MESSAGE_REMARK_PLUGINS: StreamdownProps["remarkPlugins"] = [
  remarkMarkMath,
];
