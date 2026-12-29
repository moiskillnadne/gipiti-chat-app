"use client";

import { type ReactElement, useEffect, useState } from "react";

import { siteLegalContent } from "@/lib/marketing/site-v2-legal-content";

import styles from "./legal.module.css";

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
 * And a button for all of them at once: some browsers do not search the text
 * of a closed section. Without scripts the sections still open by hand.
 */
export function DocumentOpeners(): ReactElement | null {
  const [isAllOpen, setIsAllOpen] = useState<boolean | null>(null);

  useEffect(() => {
    // `toggle` does not bubble: each section reports its own.
    const readState = (): void => {
      setIsAllOpen(listSections().every((section) => section.open));
    };
    const sections = listSections();
    for (const section of sections) {
      section.addEventListener("toggle", readState);
    }
    readState();

    return () => {
      for (const section of sections) {
        section.removeEventListener("toggle", readState);
      }
    };
  }, []);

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

  if (isAllOpen === null) {
    return null;
  }

  const toggleAll = (): void => {
    for (const section of listSections()) {
      section.open = !isAllOpen;
    }
  };

  return (
    <button className={styles.openAll} onClick={toggleAll} type="button">
      {isAllOpen ? siteLegalContent.closeAll : siteLegalContent.openAll}
    </button>
  );
}
