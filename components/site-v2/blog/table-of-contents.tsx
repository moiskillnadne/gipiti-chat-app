"use client";

import { type ReactElement, useEffect, useState } from "react";
import type { ArticleHeading } from "@/components/blog/markdown/render-article";
import styles from "./article.module.css";

// A heading counts as reached once it is this close to the top of the window.
const READING_LINE_PX = 140;

/** The sections of the article beside it on a wide screen, the current one bold. */
export const TableOfContents = ({
  headings,
  label,
}: {
  headings: ArticleHeading[];
  label: string;
}): ReactElement => {
  const [currentId, setCurrentId] = useState(headings.at(0)?.id);

  useEffect(() => {
    const update = () => {
      const reached = headings.filter(
        ({ id }) =>
          (document.getElementById(id)?.getBoundingClientRect().top ??
            Number.POSITIVE_INFINITY) < READING_LINE_PX
      );
      setCurrentId((reached.at(-1) ?? headings.at(0))?.id);
    };

    update();
    window.addEventListener("scroll", update, { passive: true });

    return () => window.removeEventListener("scroll", update);
  }, [headings]);

  return (
    <nav aria-labelledby="contents-label" className={styles.contents}>
      <p className="sr-only" id="contents-label">
        {label}
      </p>
      {headings.map(({ id, text }) => (
        <a
          aria-current={id === currentId ? "location" : undefined}
          href={`#${id}`}
          key={id}
        >
          {text}
        </a>
      ))}
    </nav>
  );
};
