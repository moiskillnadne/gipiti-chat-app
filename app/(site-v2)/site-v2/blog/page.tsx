import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import { BlogCtaBand } from "@/components/site-v2/blog/blog-cta";
import { IndexLists } from "@/components/site-v2/blog/index-lists";
import { PageHeading } from "@/components/site-v2/headings";
import shared from "@/components/site-v2/shared.module.css";
import { SitePage } from "@/components/site-v2/site-page";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { buildBlogIndexJsonLd } from "@/lib/blog/json-ld";
import { blogIndexMetadata } from "@/lib/blog/metadata";
import { getAllPublishedPosts } from "@/lib/blog/posts";
import { getTranslations } from "@/lib/i18n/translate";
import { toJsonLdString } from "@/lib/marketing/json-ld";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = blogIndexMetadata;

export default async function BlogIndexPage(): Promise<ReactElement> {
  if (!IS_BLOG_INDEX_ENABLED) {
    notFound();
  }

  const posts = await getAllPublishedPosts();
  const t = await getTranslations("blog");

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildBlogIndexJsonLd(posts)),
        }}
        type="application/ld+json"
      />
      <SitePage>
        <div className={shared.wrap} data-section="hero">
          <PageHeading
            lead={t("hero.subtitle")}
            title={`${t("hero.title")} ${t("hero.titleAccent")}`}
          />
        </div>
        {posts.length === 0 ? (
          <p className={shared.wrap}>{t("empty")}</p>
        ) : (
          <>
            <IndexLists posts={posts} />
            <BlogCtaBand />
          </>
        )}
      </SitePage>
    </>
  );
}
