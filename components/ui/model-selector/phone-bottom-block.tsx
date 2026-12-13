"use client";

import { type RefObject, forwardRef } from "react";

import type { OldVersionsEntry } from "@/lib/model-picker/picker-rows";

import { OldVersionsEntryButton } from "./old-versions-entry";
import { SearchInput } from "./search-input";

type PhoneBottomBlockProps = {
  query: string;
  onQueryChange: (query: string) => void;
  /** Null while searching and in the old view. */
  oldEntry: OldVersionsEntry | null;
  entryRef: RefObject<HTMLButtonElement>;
  onOpenOld: () => void;
};

/** Divider, the «Старые версии» row and the search field, outside the scrolling list. */
export const PhoneBottomBlock = forwardRef<
  HTMLInputElement,
  PhoneBottomBlockProps
>(function PhoneBottomBlock(
  { query, onQueryChange, oldEntry, entryRef, onOpenOld },
  searchRef
) {
  return (
    <div className="flex-none border-rule border-t px-4 pt-1.5 pb-[30px]">
      {oldEntry ? (
        <div className="mb-1.5">
          <OldVersionsEntryButton
            entry={oldEntry}
            isPhone
            onOpen={onOpenOld}
            ref={entryRef}
          />
        </div>
      ) : null}
      <SearchInput isPhone onChange={onQueryChange} ref={searchRef} value={query} />
    </div>
  );
});
