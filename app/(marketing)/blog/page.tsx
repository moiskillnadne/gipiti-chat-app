import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlogCta } from "@/components/blog/blog-cta";
import { BlogIndex } from "@/components/blog/blog-index";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingNav } from "@/components/landing/landing-nav";
import { IS_BLOG_INDEX_ENABLED } from "@/lib/blog/config";
import { buildBlogIndexJsonLd } from "@/lib/blog/json-ld";
import { getAllPublishedPosts } from "@/lib/blog/posts";
import { type Messages, messages } from "@/lib/i18n/dictionary";
import { toJsonLdString } from "@/lib/marketing/json-ld";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = {
  title: {
    absolute: "Блог GIPITI — статьи о моделях, продукте и инженерии",
  },
  description:
    "Запуски моделей, инженерные разборы и гайды по работе с нейросетями — из первых рук от команды GIPITI.",
  alternates: { canonical: "https://gipiti.ru/blog" },
  openGraph: {
    type: "website",
    title: "Блог GIPITI",
    description:
      "Запуски моделей, инженерные разборы и гайды по работе с нейросетями от команды GIPITI.",
    url: "https://gipiti.ru/blog",
    siteName: "GIPITI",
    locale: "ru_RU",
    images: [DEFAULT_OG_IMAGE],
  },
  // Without its own `twitter` the page inherits the home page's card title.
  twitter: { card: "summary_large_image" },
};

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
