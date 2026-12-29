import {
  DEVELOPERS_PATH,
  IS_DEVELOPERS_SECTION_ENABLED,
} from "./developers-config";

/** Copy of the shell of the new public site (`components/site-v2/*`). */
export type SiteNavLink = { label: string; href: string };

/** Only once the developers section is launched, as on the old pages. */
const developersLinks: readonly SiteNavLink[] = IS_DEVELOPERS_SECTION_ENABLED
  ? [{ label: "API", href: DEVELOPERS_PATH }]
  : [];

/** The header links of every new page but the home page, which has anchors. */
export const siteNavLinks: readonly SiteNavLink[] = [
  { label: "Модели", href: "/models" },
  ...developersLinks,
  { label: "Возможности", href: "/#features" },
  { label: "Цены", href: "/#pricing" },
  { label: "Блог", href: "/blog" },
];

export const siteBreadcrumbs = {
  label: "Вы здесь",
  home: { label: "Главная", href: "/" },
};
