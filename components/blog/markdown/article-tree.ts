import type { Element, Root } from "hast";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import {
  ARTICLE_HTML_SCHEMA,
  rehypeUnprefixIds,
} from "@/components/elements/message-html-schema";

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeUnprefixIds)
  .use(rehypeSanitize, ARTICLE_HTML_SCHEMA);

/** Markdown to a sanitized HTML tree: the only way the blog reads an article. */
export const buildArticleTree = async (markdown: string): Promise<Root> =>
  (await processor.run(processor.parse(markdown))) as Root;

/** Every element of the tree, depth first. */
export const listElements = (node: Root | Element): Element[] =>
  node.children.flatMap((child) =>
    child.type === "element" ? [child, ...listElements(child)] : []
  );
