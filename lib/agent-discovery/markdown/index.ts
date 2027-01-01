import {
  DEVELOPERS_DOCS_PATH,
  DEVELOPERS_PATH,
} from "@/lib/marketing/developers-config";
import { getTaskLandingByPath } from "@/lib/marketing/task-landings";
import { buildAppPageMarkdown } from "./app";
import { buildBlogIndexMarkdown, buildBlogPostMarkdown } from "./blog";

import {
  buildDevelopersDocsMarkdown,
  buildDevelopersMarkdown,
} from "./developers";
import { buildHomeMarkdown } from "./home";
import { buildModelsIndexMarkdown, buildModelsSlugMarkdown } from "./models";
import { BLOG_PREFIX, isMarkdownNegotiablePath, MODELS_PREFIX } from "./paths";
import { buildTaskMarkdown } from "./tasks";

/**
 * Resolves a public page path to its Markdown representation. Path matching
 * lives in `./paths` so `proxy.ts` can reuse it without importing the
 * filesystem-backed blog loader.
 */

/** Markdown for a public page, or `null` when the path has no Markdown view. */
export const getMarkdownForPath = async (
  pathname: string
): Promise<string | null> => {
  if (pathname === "/") {
    return buildHomeMarkdown();
  }

  // Off while the section is not launched, so the page's 404 and this agree.
  if (pathname === DEVELOPERS_PATH || pathname === DEVELOPERS_DOCS_PATH) {
    if (!isMarkdownNegotiablePath(pathname)) {
      return null;
    }

    return pathname === DEVELOPERS_PATH
      ? await buildDevelopersMarkdown()
      : await buildDevelopersDocsMarkdown();
  }

  if (pathname === "/app") {
    return await buildAppPageMarkdown();
  }

  const taskLanding = getTaskLandingByPath(pathname);
  if (taskLanding) {
    return buildTaskMarkdown(taskLanding);
  }

  if (pathname === "/models") {
    return buildModelsIndexMarkdown();
  }

  if (pathname === "/blog") {
    return await buildBlogIndexMarkdown();
  }

  if (pathname.startsWith(MODELS_PREFIX)) {
    return buildModelsSlugMarkdown(pathname.slice(MODELS_PREFIX.length));
  }

  if (pathname.startsWith(BLOG_PREFIX)) {
    return await buildBlogPostMarkdown(pathname.slice(BLOG_PREFIX.length));
  }

  return null;
};
