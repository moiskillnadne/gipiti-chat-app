import type { Metadata } from "next";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";
import { SITE_URL } from "@/lib/seo/site";
import type { BlogPost } from "./types";

/** Metadata of `/blog`, shared by both versions of the page. */
export const blogIndexMetadata: Metadata = {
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

/** Metadata of an article, shared by both versions of the page. */
export const buildArticleMetadata = ({
  slug,
  frontmatter,
}: Pick<BlogPost, "slug" | "frontmatter">): Metadata => {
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
};
