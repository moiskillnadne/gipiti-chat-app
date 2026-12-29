/**
 * A visitor walks the whole public site by its own links: every page is of the
 * version they started with, a link to a part of the home page ends there, and
 * a new page starts at its top. Once by client navigation, once by full loads.
 */
import { expect, type Page, test } from "@playwright/test";

type Version = "old" | "new";

type Step = {
  href: string | RegExp;
  path: RegExp;
  /** The part of the home page the link names. */
  anchor?: string;
};

const ARTICLE = /^\/blog\/[a-z0-9-]+$/;
const MODEL = /^\/models\/(kling|claude|nano|flux|gpt|seedance|veo)[a-z0-9-]*$/;

const STEPS: Step[] = [
  { href: "/models", path: /\/models$/ },
  {
    href: "/models/video-generation",
    path: /\/models\/video-generation$/,
  },
  { href: MODEL, path: /\/models\/[a-z0-9-]+$/ },
  { href: "/blog", path: /\/blog$/ },
  { href: ARTICLE, path: /\/blog\/[a-z0-9-]+$/ },
  { href: "/#pricing", path: /\/#pricing$/, anchor: "#pricing" },
  { href: "/developers", path: /\/developers$/ },
  { href: "/developers/docs", path: /\/developers\/docs$/ },
  { href: "/#features", path: /\/#features$/, anchor: "#features" },
  { href: "/legal/offer", path: /\/legal\/offer$/ },
  { href: "/legal/privacy", path: /\/legal\/privacy$/ },
  { href: "/login", path: /\/login$/ },
  { href: "/register", path: /\/register$/ },
];

/** Full loads of what the walk visits. */
const PATHS = [
  "/",
  "/models",
  "/models/video-generation",
  "/models/kling-4-5",
  "/blog",
  "/developers",
  "/developers/docs",
  "/legal/offer",
  "/legal/privacy",
  "/legal/requisites",
  "/legal/support",
  "/login",
  "/register",
  "/forgot-password",
];

const WIDTHS = [390, 1440];

/** Where an anchor's block has to be: under the header, near the top. */
const ANCHOR_TOP = { from: -80, to: 260 };

const expectVersion = async (page: Page, version: Version): Promise<void> => {
  await expect(page.locator('[data-site="v2"]')).toHaveCount(
    version === "new" ? 1 : 0
  );
};

const expectAnchor = async (page: Page, anchor: string): Promise<void> => {
  await expect
    .poll(
      async () => {
        const box = await page.locator(anchor).boundingBox();
        return box ? box.y >= ANCHOR_TOP.from && box.y <= ANCHOR_TOP.to : false;
      },
      { message: `${anchor} is in view`, timeout: 10_000 }
    )
    .toBe(true);
};

/** Marks the document if the other version is ever on screen. */
const watchForFlash = async (page: Page, version: Version): Promise<void> => {
  await page.addInitScript((isNew) => {
    new MutationObserver(() => {
      // A page has a heading once it is there to be seen.
      if (!document.querySelector("h1, h3")) {
        return;
      }
      if (
        Boolean(document.querySelector('[data-site="v2"]')) !== isNew &&
        !window.sessionStorage.getItem("flash")
      ) {
        window.sessionStorage.setItem("flash", window.location.pathname);
      }
    }).observe(document, { childList: true, subtree: true });
  }, version === "new");
};

/**
 * The first link to `href` that a visitor can press where they are, in the
 * mobile menu if need be.
 */
const findLink = async (page: Page, href: string | RegExp) => {
  const lookUp = async () => {
    const links = page.locator("a[href]:visible");
    for (const link of await links.all()) {
      const target = (await link.getAttribute("href")) ?? "";
      // On the home page its own parts are linked without the slash.
      const isMatch =
        typeof href === "string"
          ? target === href ||
            (href.startsWith("/#") && target === href.slice(1))
          : href.test(target);
      if (isMatch) {
        return link;
      }
    }
    return null;
  };
  const link = await lookUp();
  if (link) {
    return link;
  }
  const burger = page.getByRole("button", { name: "Открыть меню" });
  if (await burger.isVisible()) {
    await burger.click();
    return lookUp();
  }
  return null;
};

for (const width of WIDTHS) {
  for (const version of ["old", "new"] as const) {
    test.describe(`${version} site at ${width} px`, () => {
      test.use({ viewport: { width, height: 800 } });

      test("by its links", async ({ page }) => {
        await watchForFlash(page, version);
        await page.goto(`/?landing=${version}`);
        await expectVersion(page, version);
        const loaded: string[] = [];

        for (const step of STEPS) {
          let link = await findLink(page, step.href);
          // Some old pages have no header or footer: home again, as by hand.
          if (!link) {
            await page.goto("/");
            link = await findLink(page, step.href);
          }
          if (!link) {
            loaded.push(String(step.href));
            continue;
          }
          await link.click();
          await expect(page).toHaveURL(step.path);
          await expectVersion(page, version);
          await page.waitForLoadState("networkidle");
          if (step.anchor) {
            await expectAnchor(page, step.anchor);
          } else {
            await expect
              .poll(() => page.evaluate(() => window.scrollY))
              .toBe(0);
          }
        }

        const flash = await page.evaluate(() =>
          window.sessionStorage.getItem("flash")
        );
        expect(flash).toBeNull();
        // The new site links every one of its pages; the old one does not.
        if (version === "new") {
          expect(loaded).toEqual([]);
        }
        test.info().annotations.push({
          type: "unlinked",
          description: loaded.join(", "),
        });
      });

      test("by full loads", async ({ page }) => {
        await watchForFlash(page, version);
        await page.goto(`/?landing=${version}`);

        for (const path of PATHS) {
          await page.goto(path);
          await expectVersion(page, version);
          expect(await page.evaluate(() => window.scrollY)).toBe(0);
        }
        for (const anchor of ["#pricing", "#features"]) {
          // From another page, so that the load is a whole one.
          await page.goto("/blog");
          await page.goto(`/${anchor}`);
          await expectVersion(page, version);
          await expectAnchor(page, anchor);
        }

        const flash = await page.evaluate(() =>
          window.sessionStorage.getItem("flash")
        );
        expect(flash).toBeNull();
      });
    });
  }
}
