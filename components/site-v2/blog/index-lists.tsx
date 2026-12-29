import type { ReactElement } from "react";
import { BLOG_CATEGORIES } from "@/lib/blog/categories";
import { arrangeBlogIndex } from "@/lib/blog/index-layout";
import { DEVELOPERS_BLOG_CATEGORY } from "@/lib/blog/schema";
import type { BlogPostMeta } from "@/lib/blog/types";
import { getTranslations } from "@/lib/i18n/translate";
import { BlogFilter, type FilterEntry } from "./blog-filter";
import { DeveloperRow } from "./developer-row";
import { FeaturedPost } from "./featured-post";
import { PostCard } from "./post-card";
import { formatPostMeta } from "./post-meta";

// As on the old page: fewer articles than this need no filter.
const MIN_POSTS_FOR_FILTERS = 6;

/** The articles of `/blog`, rendered on the server and narrowed on the client. */
export const IndexLists = async ({
  posts,
}: {
  posts: BlogPostMeta[];
}): Promise<ReactElement> => {
  const t = await getTranslations("blog");
  const labels = { reading: t("reading") };
  const { featured, cards, developerPosts } = arrangeBlogIndex(posts);
  const toEntry = (
    post: BlogPostMeta,
    node: (meta: string) => ReactElement
  ): FilterEntry => ({
    key: post.slug,
    category: post.frontmatter.category,
    node: node(formatPostMeta(post, labels)),
  });
  const toCount = (count: number): string => t("count", { count });

  const categories = BLOG_CATEGORIES.map((category) => ({
    id: category,
    label: category,
    total: posts.filter((post) => post.frontmatter.category === category)
      .length,
  })).filter(({ total }) => total > 0);
  const tabs =
    posts.length >= MIN_POSTS_FOR_FILTERS
      ? [
          { id: "all", label: t("filters.all"), count: toCount(posts.length) },
          ...categories.map(({ id, label, total }) => ({
            id,
            label,
            count: toCount(total),
          })),
        ]
      : [];

  return (
    <BlogFilter
      allCount={toCount(posts.length)}
      cards={cards.map((post) =>
        toEntry(post, (meta) => <PostCard meta={meta} post={post} />)
      )}
      cardsTitle={t("sectionTitle")}
      developerRows={developerPosts.map((post) =>
        toEntry(post, (meta) => <DeveloperRow meta={meta} post={post} />)
      )}
      developersTitle={DEVELOPERS_BLOG_CATEGORY}
      emptyText={t("categoryEmpty")}
      featured={
        featured
          ? toEntry(featured, (meta) => (
              <FeaturedPost
                badge={t("featuredBadge")}
                meta={meta}
                post={featured}
              />
            ))
          : null
      }
      tabs={tabs}
    />
  );
};
