import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { READY_SITE_PAGES } from "@/lib/experiments/ready-site-pages";
import {
  findSitePage,
  SITE_PAGES,
  toPublicPath,
  toSiteV2Path,
} from "@/lib/experiments/site-pages";

const APP = resolve(__dirname, "../../../app");
const NEW_PAGES = join(APP, "(site-v2)/site-v2");
const OLD_GROUPS = readdirSync(APP).filter(
  (name) => name.startsWith("(") && name !== "(site-v2)"
);

const pageFile = (root: string, page: string): string =>
  join(root, page, "page.tsx");

describe("the pages of the public site test", () => {
  it.each(SITE_PAGES)("%s has an old page", (page) => {
    const hasOldPage = OLD_GROUPS.some((group) =>
      existsSync(pageFile(join(APP, group), page))
    );

    expect(hasOldPage).toBe(true);
  });

  it.each(READY_SITE_PAGES)("%s, marked ready, has a new page", (page) => {
    expect(existsSync(pageFile(NEW_PAGES, page))).toBe(true);
  });

  it.each([
    ["/", "/"],
    ["/models", "/models"],
    ["/models/gpt-6", "/models/[slug]"],
    ["/blog/kak-polzovatsya", "/blog/[slug]"],
    ["/developers/docs", "/developers/docs"],
    ["/blog/preview", null],
    ["/models/a/b", null],
    ["/manage-subscription", null],
    ["/i/code", null],
    ["/site-v2/models", null],
  ])("reads %s as %s", (pathname, page) => {
    expect(findSitePage(pathname)).toBe(page);
  });

  it.each([
    "/site-v2//evil.example/x",
    "/site-v2///evil.example",
    "/site-v2/\\evil.example",
  ])("never reads %s as another host", (pathname) => {
    const publicPath = toPublicPath(pathname);

    expect(new URL(publicPath, "https://gipiti.ru").host).toBe("gipiti.ru");
  });

  it.each([
    ["/", "/site-v2"],
    ["/legal/offer", "/site-v2/legal/offer"],
  ])("mirrors %s at %s and back", (publicPath, internalPath) => {
    expect(toSiteV2Path(publicPath)).toBe(internalPath);
    expect(toPublicPath(internalPath)).toBe(publicPath);
  });
});
