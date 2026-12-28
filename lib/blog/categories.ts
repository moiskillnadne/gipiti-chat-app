/**
 * Article categories shown as filter chips on the blog index. Stored verbatim in
 * frontmatter and validated as an enum, so an unknown category fails the build.
 * Apart from the schema, so the index does not ship the validator to the browser.
 */
export const BLOG_CATEGORIES = ["Гайды", "Анонсы", "Разработчикам"] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];
