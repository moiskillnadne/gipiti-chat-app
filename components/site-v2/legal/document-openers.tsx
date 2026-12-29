"use client";

import { useEffect } from "react";

const listSections = (): HTMLDetailsElement[] => [
  ...document.querySelectorAll<HTMLDetailsElement>("main details"),
];

/** Opens the section the address or a link points to, and marks its link. */
const showSection = (hash: string): void => {
  const id = hash.slice(1);
  const section = listSections().find((details) => details.id === id);
  if (!section) {
    return;
  }
  section.open = true;
  for (const link of document.querySelectorAll('main nav a[href^="#"]')) {
    if (link.getAttribute("href") === hash) {
      link.setAttribute("aria-current", "location");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  section.scrollIntoView();
};

/**
 * What `details` does not do by itself: open for an anchor, and print whole.
 * Without scripts the sections still open by hand.
 */
export function DocumentOpeners(): null {
  useEffect(() => {
    let closedForPrint: HTMLDetailsElement[] = [];
    const handleHashChange = (): void => {
      showSection(window.location.hash);
    };
    // A link to the address the page already has changes no hash.
    const handleClick = (event: MouseEvent): void => {
      const link = (event.target as Element).closest('main nav a[href^="#"]');
      const hash = link?.getAttribute("href");
      if (hash && hash === window.location.hash) {
        showSection(hash);
      }
    };
    const handleBeforePrint = (): void => {
      closedForPrint = listSections().filter((section) => !section.open);
      for (const section of closedForPrint) {
        section.open = true;
      }
    };
    const handleAfterPrint = (): void => {
      for (const section of closedForPrint) {
        section.open = false;
      }
    };

    handleHashChange();
    window.addEventListener("hashchange", handleHashChange);
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    document.addEventListener("click", handleClick);

    return () => {
      window.removeEventListener("hashchange", handleHashChange);
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
      document.removeEventListener("click", handleClick);
    };
  }, []);

  return null;
}
