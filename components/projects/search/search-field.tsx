"use client";

import { Search, X } from "lucide-react";
import { type Ref, useEffect, useRef } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

/** The server takes no longer query. */
const MAX_QUERY_LENGTH = 200;

type SearchFieldProps = {
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  className?: string;
  inputRef?: Ref<HTMLInputElement>;
};

export function SearchField({
  query,
  onQueryChange,
  onClose,
  className,
  inputRef,
}: SearchFieldProps) {
  const t = useTranslations("projects.redesign");

  return (
    <label
      className={cn(
        "flex min-w-0 items-center gap-2.5 border border-rule bg-card px-3.5 text-ink-3 focus-within:border-ink",
        className
      )}
    >
      <Search aria-hidden="true" className="size-4 shrink-0" />
      <input
        aria-label={t("searchLabel")}
        className="ym-disable-keys h-full min-w-0 flex-1 border-0 bg-transparent text-[15px] text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:appearance-none"
        maxLength={MAX_QUERY_LENGTH}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
            event.currentTarget.blur();
          }
        }}
        placeholder={t("searchLabel")}
        ref={inputRef}
        type="search"
        value={query}
      />
    </label>
  );
}

type MobileSearchHeaderProps = Omit<SearchFieldProps, "className" | "inputRef">;

/** The phone's search header: the field, focused, and the way out. */
export function MobileSearchHeader(props: MobileSearchHeaderProps) {
  const t = useTranslations("projects.redesign");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return (
    <header className="flex gap-2.5 px-4 py-3 md:hidden">
      <SearchField
        {...props}
        className="h-12 flex-1 rounded-[14px]"
        inputRef={inputRef}
      />
      <button
        aria-label={t("closeSearch")}
        className="flex size-12 shrink-0 items-center justify-center rounded-[12px] border border-rule bg-card text-ink"
        onClick={props.onClose}
        type="button"
      >
        <X aria-hidden="true" className="size-5" />
      </button>
    </header>
  );
}
