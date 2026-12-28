import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArticleContent } from "@/components/blog/article-content";
import { ArticleView } from "@/components/blog/article-view";
import { BlogCta } from "@/components/blog/blog-cta";
import { RelatedPosts } from "@/components/blog/related-posts";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { resolveBlogCtaVariant } from "@/lib/blog/cta-variant";
import {
  buildArticleBreadcrumbJsonLd,
  buildArticleJsonLd,
} from "@/lib/blog/json-ld";
import {
  getAllPublishedPosts,
  getAllPublishedSlugs,
  getPostBySlug,
} from "@/lib/blog/posts";
import { pickRelatedPosts } from "@/lib/blog/related-posts";
import { getTranslations } from "@/lib/i18n/translate";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { SITE_URL } from "@/lib/seo/site";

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

  if (!post) {
    return {};
  }

  const { frontmatter } = post;
  const canonical = `${SITE_URL}/blog/${slug}`;

  return {
    title: { absolute: `${frontmatter.title} | GIPITI` },
    description: frontmatter.description,
    alternates: { canonical },
    openGraph: {
      type: "article",
      title: frontmatter.title,
      description: frontmatter.description,
      url: canonical,
      siteName: "GIPITI",
      locale: "ru_RU",
      publishedTime: frontmatter.date,
      modifiedTime: frontmatter.updated,
      tags: frontmatter.tags,
      images: [
        frontmatter.coverImage
          ? { url: `${SITE_URL}${frontmatter.coverImage}` }
          : DEFAULT_OG_IMAGE,
      ],
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);

  if (!post) {
    notFound();
  }

  const t = await getTranslations("blog");
  const { frontmatter } = post;

  // The article list is gated, so when it's hidden the "back" link returns to the
  // home page rather than the 404'd `/blog`.
  const backHref = IS_BLOG_INDEX_ENABLED ? "/blog" : "/";
  const backLabel = IS_BLOG_INDEX_ENABLED
    ? t("article.backToBlog")
    : t("article.backToHome");

  const allPosts = await getAllPublishedPosts();
  const relatedPosts = pickRelatedPosts(post, allPosts);

  return (
    <>
      {/* Native <script> so the JSON-LD is server-rendered into the static HTML
          (next/script would defer it to client injection, hurting SEO). */}
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildArticleJsonLd(post)),
        }}
        type="application/ld+json"
      />
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(
            buildArticleBreadcrumbJsonLd(post, IS_BLOG_INDEX_ENABLED)
          ),
        }}
        type="application/ld+json"
      />
      <LandingNav />
      <main>
        <ArticleView
          frontmatter={frontmatter}
          readingLabel={t("article.readingFull")}
          readingTimeMinutes={post.readingTimeMinutes}
          updatedLabel={t("article.updated")}
        >
          <ArticleContent content={post.content} />
        </ArticleView>
        <RelatedPosts
          heading={t("article.related")}
          posts={relatedPosts}
          readingLabel={t("article.readingFull")}
        />
        <BlogCta variant={resolveBlogCtaVariant(frontmatter.category)} />
        <div className="back">
          <Link href={backHref}>
            <span aria-hidden="true">←</span> {backLabel}
          </Link>
        </div>
      </main>
      <LandingFooter />
    </>
  );
}
