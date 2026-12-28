import type { ReactNode } from "react";

/** The wrappers `article.css` styles, shared by the page and the preview. */
export const ArticleBody = ({ children }: { children: ReactNode }) => (
  <div className="article-body">
    <div className="size-full space-y-4 [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_code]:whitespace-pre-wrap [&_code]:break-words [&_pre]:max-w-full [&_pre]:overflow-x-auto">
      {children}
    </div>
  </div>
);
