import type { Element, Root } from "hast";
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import type { ReactNode } from "react";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { getTranslations } from "@/lib/i18n/translate";
import { ARTICLE_COMPONENTS } from "./article-components";
import { buildArticleTree, listElements } from "./article-tree";
import type { ArticleElementData, ImageSize } from "./element-data";
import { type CodeTheme, highlightCode } from "./highlight-code";
import { ALLOWED_IMAGE_PREFIXES, resolveAllowedUrl } from "./url-rules";

const LANGUAGE_CLASS = /language-([^\s]+)/;

export type ResolveImageSize = (src: string) => Promise<ImageSize | null>;

type RenderOptions = {
  /** Absent in the author preview: the browser has no access to the files. */
  resolveImageSize?: ResolveImageSize;
  codeTheme?: CodeTheme;
  /** Gives the `h2` headings the addresses `listArticleHeadings` returns. */
  hasHeadingIds?: boolean;
};

export type ArticleHeading = { id: string; text: string };

const setData = (element: Element, data: ArticleElementData): void => {
  element.data = { ...element.data, ...data };
};

const readText = (element: Element): string =>
  element.children
    .map((child) => {
      if (child.type === "text") {
        return child.value;
      }

      return child.type === "element" ? readText(child) : "";
    })
    .join("");

const assignHeadingIds = (tree: Root): ArticleHeading[] =>
  listElements(tree)
    .filter((element) => element.tagName === "h2")
    .map((element, index) => {
      const id = `s${index + 1}`;
      element.properties.id = id;

      return { id, text: readText(element) };
    });

/** The sections of an article, for its table of contents. */
export const listArticleHeadings = async (
  markdown: string
): Promise<ArticleHeading[]> =>
  assignHeadingIds(await buildArticleTree(markdown));

const prepareCodeBlock = async (
  pre: Element,
  codeTheme: CodeTheme | undefined
): Promise<void> => {
  const code = pre.children.find(
    (child): child is Element =>
      child.type === "element" && child.tagName === "code"
  );

  if (!code) {
    return;
  }

  const classNames = [code.properties.className ?? []].flat().join(" ");
  const language = LANGUAGE_CLASS.exec(classNames)?.[1] ?? "";
  const source = readText(code);
  const t = await getTranslations("blog.code");

  setData(pre, {
    codeBlock: {
      code: source,
      language,
      highlightedHtml: await highlightCode(source, language, codeTheme),
      downloadLabel: t("download"),
      copyLabel: t("copy"),
    },
  });
};

const prepareImage = async (
  image: Element,
  resolveImageSize: ResolveImageSize
): Promise<void> => {
  const src = resolveAllowedUrl(image.properties.src, ALLOWED_IMAGE_PREFIXES);
  const imageSize = src ? await resolveImageSize(src) : null;

  if (imageSize) {
    setData(image, { imageSize });
  }
};

// Everything asynchronous happens here: the conversion to React is not.
const prepareTree = async (
  tree: Root,
  { resolveImageSize, codeTheme, hasHeadingIds }: RenderOptions
): Promise<void> => {
  if (hasHeadingIds) {
    assignHeadingIds(tree);
  }

  await Promise.all(
    listElements(tree).map(async (element) => {
      if (element.tagName === "pre") {
        await prepareCodeBlock(element, codeTheme);
      } else if (element.tagName === "img" && resolveImageSize) {
        await prepareImage(element, resolveImageSize);
      }
    })
  );
};

/**
 * The single Markdown renderer of the blog, used by the article page (on the
 * server, at build time) and by the author preview (in the browser).
 */
export const renderArticle = async (
  markdown: string,
  options: RenderOptions = {}
): Promise<ReactNode> => {
  const tree = await buildArticleTree(markdown);
  await prepareTree(tree, options);

  return toJsxRuntime(tree, {
    Fragment,
    jsx,
    jsxs,
    components: ARTICLE_COMPONENTS,
    passNode: true,
    ignoreInvalidStyle: true,
  });
};
