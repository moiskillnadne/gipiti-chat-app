import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { SITE_URL } from "@/lib/seo/site";
import { getModifiedDate } from "./schema";
import type { BlogPost, BlogPostMeta } from "./types";

type OrganizationJsonLd = {
  "@type": "Organization";
  name: string;
  url: string;
};

export type ArticleJsonLd = {
  "@context": "https://schema.org";
  "@type": "Article";
  headline: string;
  description: string;
  datePublished: string;
  dateModified: string;
  author: OrganizationJsonLd;
  publisher: OrganizationJsonLd;
  mainEntityOfPage: string;
  inLanguage: "ru";
  keywords: string;
  image: string;
};

export type BreadcrumbListJsonLd = {
  "@context": "https://schema.org";
  "@type": "BreadcrumbList";
  itemListElement: {
    "@type": "ListItem";
    position: number;
    name: string;
    item: string;
  }[];
};

export type BlogIndexJsonLd = {
  "@context": "https://schema.org";
  "@type": "Blog";
  name: string;
  url: string;
  inLanguage: "ru";
  blogPost: {
    "@type": "BlogPosting";
    headline: string;
    url: string;
    datePublished: string;
    dateModified: string;
  }[];
};

const BLOG_NAME = "Блог GIPITI";

const organization: OrganizationJsonLd = {
  "@type": "Organization",
  name: "GIPITI",
  url: SITE_URL,
};

const articleUrl = (slug: string): string => `${SITE_URL}/blog/${slug}`;

/** Article structured data; `image` falls back to the site card without a cover. */
export const buildArticleJsonLd = (
  post: Pick<BlogPost, "slug" | "frontmatter">
): ArticleJsonLd => {
  const { frontmatter, slug } = post;
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: frontmatter.title,
    description: frontmatter.description,
    datePublished: frontmatter.date,
    dateModified: getModifiedDate(frontmatter),
    author: organization,
    publisher: organization,
    mainEntityOfPage: articleUrl(slug),
    inLanguage: "ru",
    keywords: frontmatter.tags.join(", "),
    image: frontmatter.coverImage
      ? `${SITE_URL}${frontmatter.coverImage}`
      : DEFAULT_OG_IMAGE.url,
  };
};

/** Home → Blog (only while the index page exists) → the article. */
export const buildArticleBreadcrumbJsonLd = (
  post: Pick<BlogPost, "slug" | "frontmatter">,
  isBlogIndexEnabled: boolean
): BreadcrumbListJsonLd => {
  const crumbs = [
    { name: "Главная", item: SITE_URL },
    ...(isBlogIndexEnabled ? [{ name: "Блог", item: `${SITE_URL}/blog` }] : []),
    { name: post.frontmatter.title, item: articleUrl(post.slug) },
  ];

  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      ...crumb,
    })),
  };
};

/** Blog structured data for the index page. */
export const buildBlogIndexJsonLd = (
  posts: BlogPostMeta[]
): BlogIndexJsonLd => ({
  "@context": "https://schema.org",
  "@type": "Blog",
  name: BLOG_NAME,
  url: `${SITE_URL}/blog`,
  inLanguage: "ru",
  blogPost: posts.map(({ slug, frontmatter }) => ({
    "@type": "BlogPosting",
    headline: frontmatter.title,
    url: articleUrl(slug),
    datePublished: frontmatter.date,
    dateModified: getModifiedDate(frontmatter),
  })),
});
