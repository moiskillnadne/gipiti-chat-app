import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogCta } from "@/components/blog/blog-cta";
import { BlogIndex } from "@/components/blog/blog-index";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { buildBlogIndexJsonLd } from "@/lib/blog/json-ld";
import { blogIndexMetadata } from "@/lib/blog/metadata";
import { getAllPublishedPosts } from "@/lib/blog/posts";
import { type Messages, messages } from "@/lib/i18n/dictionary";
import { toJsonLdString } from "@/lib/marketing/json-ld";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = blogIndexMetadata;

export default async function BlogIndexPage() {
  // Manually gated until there are enough articles to launch the list page.
  if (!IS_BLOG_INDEX_ENABLED) {
    notFound();
  }

  const posts = await getAllPublishedPosts();

  return (
    <>
      <script
        // biome-ignore lint/security/noDangerouslySetInnerHtml: JSON-LD for SEO
        dangerouslySetInnerHTML={{
          __html: toJsonLdString(buildBlogIndexJsonLd(posts)),
        }}
        type="application/ld+json"
      />
      <LandingNav />
      <main>
        <BlogIndex
          cta={<BlogCta />}
          messages={(messages as Messages).blog}
          posts={posts}
        />
      </main>
      <LandingFooter />
    </>
  );
}
