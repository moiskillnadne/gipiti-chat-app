import { readImageSize } from "@/lib/blog/image-size";
import { ArticleBody } from "./markdown/article-body";
import { renderArticle } from "./markdown/render-article";

type ArticleContentProps = {
  content: string;
};

/** The article body, rendered on the server: no Markdown engine is shipped. */
export const ArticleContent = async ({ content }: ArticleContentProps) => (
  <ArticleBody>
    {await renderArticle(content, { resolveImageSize: readImageSize })}
  </ArticleBody>
);
