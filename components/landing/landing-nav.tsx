"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TrackedLink } from "@/components/analytics/tracked-link";

import { isLandingSectionLink } from "@/lib/marketing/landing-links";
import {
  landingLoginLink,
  landingNavLinks,
  landingRegisterLink,
} from "@/lib/marketing/landing-nav-links";

import { LandingMobileMenu } from "./landing-mobile-menu";

// How far the page is scrolled before the header gets its backdrop.
const SCROLLED_AFTER_PX = 50;

export const LandingNav = () => {
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > SCROLLED_AFTER_PX);
    };

    // A reload or an anchor link opens the page already scrolled.
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      className={`fixed top-0 z-50 w-full border-b backdrop-blur-xl transition-[background-color,border-color] duration-300 ease-in-out motion-reduce:transition-none ${
        isScrolled
          ? "border-zinc-800/50 bg-zinc-950/90"
          : "border-zinc-800/0 bg-zinc-950/0"
      }`}
    >
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4">
        <Link
          className="font-bold text-2xl text-white"
          href="/"
          prefetch={false}
        >
          GIPITI
        </Link>

        <div className="hidden items-center gap-6 md:flex lg:gap-8">
          {landingNavLinks.map((link) => (
            <Link
              className="text-sm text-zinc-400 transition-colors hover:text-white"
              href={link.href}
              key={link.href}
              prefetch={isLandingSectionLink(link.href) ? false : undefined}
            >
              {link.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-4">
          <Link
            className="text-sm text-zinc-400 transition-colors hover:text-white"
            href={landingLoginLink.href}
            prefetch={false}
          >
            {landingLoginLink.label}
          </Link>
          {/* Below `sm` the mobile menu carries this action. */}
          <TrackedLink
            className="hidden rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 px-5 py-2 font-medium text-sm text-white transition-all hover:shadow-indigo-500/25 hover:shadow-lg sm:inline-flex"
            href={landingRegisterLink.href}
            placement="landing_nav"
            prefetch={false}
          >
            {landingRegisterLink.label}
          </TrackedLink>
          <LandingMobileMenu />
        </div>
      </nav>
    </header>
  );
};
