"use client";

import { Search } from "lucide-react";
import { type ChangeEvent, type ReactElement, useState } from "react";

import { modelsSearchContent } from "@/lib/marketing/models-page-content";

import styles from "./catalog.module.css";
import { isModelMatch } from "./search-models";

/** Hides what does not match among the server-rendered items under `rootId`. */
const filterCatalog = (rootId: string, query: string): boolean => {
  const root = document.getElementById(rootId);
  if (!root) {
    return false;
  }

  root.toggleAttribute("data-searching", query.trim() !== "");
  let hasMatch = false;
  for (const item of root.querySelectorAll<HTMLElement>("[data-search]")) {
    const isMatch = isModelMatch(item.dataset.search ?? "", query);
    item.hidden = !isMatch;
    hasMatch ||= isMatch;
  }
  for (const section of root.querySelectorAll<HTMLElement>(
    "[data-model-section]"
  )) {
    section.hidden = !section.querySelector("[data-search]:not([hidden])");
  }

  return hasMatch;
};

export const CatalogSearch = ({ rootId }: { rootId: string }): ReactElement => {
  const [isEmpty, setIsEmpty] = useState(false);

  const handleChange = (event: ChangeEvent<HTMLInputElement>): void => {
    setIsEmpty(!filterCatalog(rootId, event.target.value));
  };

  return (
    <search>
      <label className={styles.search}>
        <Search aria-hidden="true" size={20} />
        <input
          aria-label={modelsSearchContent.label}
          autoComplete="off"
          className="ym-disable-keys"
          onChange={handleChange}
          placeholder={modelsSearchContent.placeholder}
          type="search"
        />
      </label>
      <p aria-live="polite" className={styles.nothing}>
        {isEmpty ? modelsSearchContent.nothingFound : ""}
      </p>
    </search>
  );
};
