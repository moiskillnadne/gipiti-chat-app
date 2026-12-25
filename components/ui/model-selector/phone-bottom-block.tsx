"use client";

import { forwardRef } from "react";

import type { OldVersionsEntry } from "@/lib/model-picker/picker-rows";

import { OldVersionsEntryButton } from "./old-versions-entry";
import { SearchInput } from "./search-input";

type PhoneBottomBlockProps = {
  query: string;
  onQueryChange: (query: string) => void;
  /** Null while searching and in the old view. */
  oldEntry: OldVersionsEntry | null;
  onOpenOld: () => void;
};

/** Divider, the «Старые версии» row and the search field, outside the scrolling list. */
export const PhoneBottomBlock = forwardRef<
  HTMLInputElement,
  PhoneBottomBlockProps
>(function PhoneBottomBlock(
  { query, onQueryChange, oldEntry, onOpenOld },
  searchRef
) {
  return (
    <div className="flex-none border-rule border-t bg-white px-3.5 pt-1.5 pb-(--sheet-bottom-space)">
      {oldEntry ? (
        <div className="mb-1.5">
          <OldVersionsEntryButton
            entry={oldEntry}
            isPhone
            onOpen={onOpenOld}
          />
        </div>
      ) : null}
      <SearchInput isPhone onChange={onQueryChange} ref={searchRef} value={query} />
    </div>
  );
});
