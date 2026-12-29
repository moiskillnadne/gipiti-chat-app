"use client";

import {
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { modelsSearchContent } from "@/lib/marketing/models-page-content";

import styles from "./catalog.module.css";

type CollapsibleListProps = {
  className: string;
  count: number;
  initial: 4 | 8 | 12;
  children: ReactNode;
};

const collapsedClasses = {
  4: styles.after4,
  8: styles.after8,
  12: styles.after12,
};

/**
 * A list that shows its first items. The rest is in the document all along, so
 * it is indexed and the search finds it.
 */
export const CollapsibleList = ({
  className,
  count,
  initial,
  children,
}: CollapsibleListProps): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const isCollapsed = count > initial && !isOpen;

  // The button leaves with the click: focus moves to the first new item.
  useEffect(() => {
    if (isOpen) {
      listRef.current?.children[initial]?.querySelector("a")?.focus();
    }
  }, [isOpen, initial]);

  return (
    <>
      <ul
        className={`${className} ${isCollapsed ? collapsedClasses[initial] : ""}`}
        data-collapsible
        ref={listRef}
      >
        {children}
      </ul>
      {isCollapsed ? (
        <button
          className={styles.more}
          onClick={() => setIsOpen(true)}
          type="button"
        >
          {modelsSearchContent.showMore}
        </button>
      ) : null}
    </>
  );
};
