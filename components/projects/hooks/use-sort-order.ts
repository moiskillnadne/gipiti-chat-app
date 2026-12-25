import { useCallback, useEffect, useState } from "react";

import {
  DEFAULT_SORT_ORDER,
  parseSortOrder,
  type SortOrder,
} from "../model/list";

const STORAGE_KEY = "projects-sort";

/** The chosen order of the list, kept in the browser. */
export const useSortOrder = (): [SortOrder, (order: SortOrder) => void] => {
  const [sortOrder, setSortOrder] = useState<SortOrder>(DEFAULT_SORT_ORDER);

  useEffect(() => {
    try {
      setSortOrder(parseSortOrder(window.localStorage.getItem(STORAGE_KEY)));
    } catch {
      // Storage is blocked: the order lasts as long as the page does.
    }
  }, []);

  const chooseSortOrder = useCallback((order: SortOrder): void => {
    setSortOrder(order);
    try {
      window.localStorage.setItem(STORAGE_KEY, order);
    } catch {
      // As above.
    }
  }, []);

  return [sortOrder, chooseSortOrder];
};
