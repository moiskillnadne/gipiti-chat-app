/** Copy of the shell of the new public site (`components/site-v2/*`). */
export type SiteNavLink = { label: string; href: string };

/** The header links of every new page but the home page, which has anchors. */
export const siteNavLinks: readonly SiteNavLink[] = [
  { label: "Модели", href: "/models" },
  { label: "Возможности", href: "/#features" },
  { label: "Цены", href: "/#pricing" },
  { label: "Блог", href: "/blog" },
];

export const siteBreadcrumbs = {
  label: "Вы здесь",
  home: { label: "Главная", href: "/" },
};
