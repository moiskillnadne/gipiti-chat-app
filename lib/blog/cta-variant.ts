import { IS_DEVELOPERS_SECTION_ENABLED } from "@/lib/marketing/developers-config";

import { DEVELOPERS_BLOG_CATEGORY } from "./schema";

export type BlogCtaVariant = "chat" | "developers";

/**
 * Which call-to-action closes an article. The developers one points to
 * `/developers`, which is a 404 while the section is off, so it falls back to
 * the chat one then.
 */
export const resolveBlogCtaVariant = (
  category: string,
  isDevelopersSectionEnabled: boolean = IS_DEVELOPERS_SECTION_ENABLED
): BlogCtaVariant =>
  isDevelopersSectionEnabled && category === DEVELOPERS_BLOG_CATEGORY
    ? "developers"
    : "chat";
