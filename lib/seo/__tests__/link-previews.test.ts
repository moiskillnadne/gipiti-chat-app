import { stat } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { metadata as loginMetadata } from "@/app/(auth)/login/layout";
import { metadata as registerMetadata } from "@/app/(auth)/register/layout";
import { getAllPublishedPosts } from "@/lib/blog/posts";
import { DEFAULT_OG_IMAGE } from "@/lib/seo/open-graph";

vi.mock("server-only", () => ({}));

/** Telegram does not take a larger picture for a link preview. */
const MAX_PREVIEW_IMAGE_BYTES = 5_000_000;

describe("link previews", () => {
  it.each([
    ["/login", loginMetadata],
    ["/register", registerMetadata],
  ])("shows the site card for %s", (_path, metadata) => {
    expect(metadata.openGraph?.images).toEqual([DEFAULT_OG_IMAGE]);
  });

  it("keeps every article cover small enough for a messenger", async () => {
    const posts = await getAllPublishedPosts();
    const covers = posts.flatMap(({ frontmatter }) =>
      frontmatter.coverImage ? [frontmatter.coverImage] : []
    );

    const sizes = await Promise.all(
      covers.map(async (cover) => ({
        cover,
        bytes: (await stat(path.join(process.cwd(), "public", cover))).size,
      }))
    );

    expect(sizes.length).toBeGreaterThan(0);
    expect(
      sizes.filter(({ bytes }) => bytes > MAX_PREVIEW_IMAGE_BYTES)
    ).toEqual([]);
  });
});
