import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import { Article } from "@/components/site-v2/blog/article";
import { BlogCtaBand } from "@/components/site-v2/blog/blog-cta";
import { RelatedPosts } from "@/components/site-v2/blog/related-posts";
import { SitePage } from "@/components/site-v2/site-page";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { resolveBlogCtaVariant } from "@/lib/blog/cta-variant";
import {
  buildArticleBreadcrumbJsonLd,
  buildArticleJsonLd,
} from "@/lib/blog/json-ld";
import { buildArticleMetadata } from "@/lib/blog/metadata";
import {
  getAllPublishedPosts,
  getAllPublishedSlugs,
  getPostBySlug,
} from "@/lib/blog/posts";
import { pickRelatedPosts } from "@/lib/blog/related-posts";
import { getTranslations } from "@/lib/i18n/translate";
import { toJsonLdString } from "@/lib/marketing/json-ld";

export const dynamic = "force-static";
export const dynamicParams = false;
export const revalidate = 3600;

type ArticlePageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams(): Promise<{ slug: string }[]> {
  const slugs = await getAllPublishedSlugs();
  return slugs.map((slug) => ({ slug }));
}

export async function generateMetadata({
  params,
}: ArticlePageProps): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  return post ? buildArticleMetadata(post) : {};
}

export default async function ArticlePage({
  params,
}: ArticlePageProps): Promise<ReactElement> {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const t = await getTranslations("blog");
  const relatedPosts = pickRelatedPosts(post, await getAllPublishedPosts());
  const jsonLdByName = {
    article: buildArticleJsonLd(post),
    breadcrumbs: buildArticleBreadcrumbJsonLd(post, IS_BLOG_INDEX_ENABLED),
  };

  return (
    <>
      {Object.entries(jsonLdByName).map(([name, jsonLd]) => (
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
          dangerouslySetInnerHTML={{ __html: toJsonLdString(jsonLd) }}
          key={name}
          type="application/ld+json"
        />
      ))}
      <SitePage>
        <Article post={post} />
        <RelatedPosts
          heading={t("article.related")}
          posts={relatedPosts}
          readingLabel={t("article.readingFull")}
        />
        <BlogCtaBand
          variant={resolveBlogCtaVariant(post.frontmatter.category)}
        />
      </SitePage>
    </>
  );
}
