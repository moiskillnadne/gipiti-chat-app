"use client";

import { type ReactNode, useEffect, useState } from "react";
import { ArticleBody } from "@/components/blog/markdown/article-body";
import { useTranslations } from "@/lib/i18n/translate";

/**
 * The preview's article body: the page's renderer, run in the browser and
 * loaded on demand.
 */
export const PreviewArticleContent = ({ content }: { content: string }) => {
  const t = useTranslations("blog.preview");
  const [body, setBody] = useState<ReactNode>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let isStale = false;

    const render = async () => {
      try {
        const { renderArticle } = await import(
          "@/components/blog/markdown/render-article"
        );
        const rendered = await renderArticle(content);

        if (!isStale) {
          setBody(rendered);
          setHasError(false);
        }
      } catch {
        if (!isStale) {
          setHasError(true);
        }
      }
    };

    render();

    return () => {
      isStale = true;
    };
  }, [content]);

  return (
    <ArticleBody>{hasError ? <p>{t("renderError")}</p> : body}</ArticleBody>
  );
};
