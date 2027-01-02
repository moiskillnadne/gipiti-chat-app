"use client";

import Link from "next/link";
import { TrackedLink } from "@/components/analytics/tracked-link";

import { isLandingSectionLink } from "@/lib/marketing/landing-links";
import {
  appPageLink,
  footerProductLinks,
  landingCatalogSectionLinks,
  landingRegisterLink,
} from "@/lib/marketing/landing-nav-links";
import {
  taskLandingLinks,
  taskLandingsLabel,
} from "@/lib/marketing/task-landing-links";

const companyLinks = [
  { label: "Блог", href: "/blog" },
  { label: "Оферта", href: "/legal/offer" },
  { label: "Конфиденциальность", href: "/legal/privacy" },
  { label: "Поддержка", href: "/legal/support" },
];

/** The home page's own sections and the app's page are not prefetched. */
const isPrefetched = (href: string): boolean =>
  !(isLandingSectionLink(href) || href === appPageLink.href);

export const LandingFooter = () => (
  <footer className="border-zinc-800 border-t px-4 py-12" data-section="footer">
    <div className="mx-auto max-w-6xl">
      <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-5">
        {/* Brand column */}
        <div>
          <Link
            className="font-bold text-white text-xl"
            href="/"
            prefetch={false}
          >
            GIPITI
          </Link>
          <p className="mt-3 max-w-xs text-sm text-zinc-500 leading-relaxed">
            GIPITI (Джипити, Гипити) — единая платформа для общения с лучшими
            AI-моделями. Доступно из России, оплата в рублях.
          </p>
          <TrackedLink
            className="mt-4 inline-flex items-center gap-2 text-indigo-400 text-sm transition-colors hover:text-indigo-300"
            href="/register"
            placement="landing_footer"
            prefetch={false}
          >
            {landingRegisterLink.label}
            <span aria-hidden="true">&rarr;</span>
          </TrackedLink>
        </div>

        {/* Product column */}
        <div>
          <h4 className="mb-4 font-medium text-sm text-white">Продукт</h4>
          <ul className="space-y-2.5">
            {footerProductLinks.map((link) => (
              <li key={link.href}>
                <Link
                  className="text-sm text-zinc-400 transition-colors hover:text-white"
                  href={link.href}
                  prefetch={isPrefetched(link.href) ? undefined : false}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Catalog column */}
        <div>
          <h4 className="mb-4 font-medium text-sm text-white">Каталог</h4>
          <ul className="space-y-2.5">
            {landingCatalogSectionLinks.map((link) => (
              <li key={link.href}>
                <Link
                  className="text-sm text-zinc-400 transition-colors hover:text-white"
                  href={link.href}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Tasks column */}
        <div>
          <h4 className="mb-4 font-medium text-sm text-white">
            {taskLandingsLabel}
          </h4>
          <ul className="space-y-2.5">
            {taskLandingLinks.map((link) => (
              <li key={link.href}>
                <Link
                  className="text-sm text-zinc-400 transition-colors hover:text-white"
                  href={link.href}
                  prefetch={false}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Company column */}
        <div>
          <h4 className="mb-4 font-medium text-sm text-white">Компания</h4>
          <ul className="space-y-2.5">
            {companyLinks.map((link) => (
              <li key={link.href}>
                <Link
                  className="text-sm text-zinc-400 transition-colors hover:text-white"
                  href={link.href}
                  prefetch={isLandingSectionLink(link.href) ? false : undefined}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Copyright */}
      <div className="mt-12 border-zinc-800/50 border-t pt-8 text-center text-sm text-zinc-600">
        &copy; {new Date().getFullYear()} GIPITI. Все права защищены.
      </div>
    </div>
  </footer>
);
