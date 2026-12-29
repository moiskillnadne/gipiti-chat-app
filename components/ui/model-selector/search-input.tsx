"use client";

import { forwardRef, type ReactNode } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

type SearchInputProps = {
  value: string;
  onChange: (value: string) => void;
  isPhone: boolean;
  /** Desktop only: what stands left of the field, such as a back button. */
  leading?: ReactNode;
};

function SearchIcon({ size }: { size: number }) {
  return (
    <svg
      aria-hidden="true"
      className="shrink-0 text-ink-3"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      width={size}
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4.3-4.3" />
    </svg>
  );
}

/** Desktop: a row at the top of the panel. Phone: a rounded field at the bottom. */
export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput({ value, onChange, isPhone, leading }, ref) {
    const t = useTranslations("modelList.picker");

    const field = (
      <label
        className={cn(
          "flex flex-none items-center gap-2.5",
          isPhone
            ? "h-12 rounded-[14px] bg-paper-2 pr-2 pl-4 focus-within:shadow-[inset_0_0_0_1.5px_var(--ink)]"
            : "h-12 border-rule border-b px-4 transition-[border-color] duration-150 ease-out focus-within:border-ink",
          leading && "min-w-0 flex-1 border-b-0 pl-1"
        )}
      >
        <SearchIcon size={isPhone ? 17 : 15} />
        <input
          aria-label={t("searchLabel")}
          autoComplete="off"
          className={cn(
            "ym-disable-keys min-w-0 flex-1 border-none bg-transparent text-ink outline-none placeholder:text-ink-3",
            isPhone ? "text-[16px]" : "text-[14px]"
          )}
          onChange={(event) => onChange(event.target.value)}
          placeholder={t(
            isPhone ? "searchPlaceholderPhone" : "searchPlaceholder"
          )}
          ref={ref}
          type="text"
          value={value}
        />
        {isPhone && value !== "" ? (
          <button
            aria-label={t("searchClear")}
            className="flex size-9 items-center justify-center [-webkit-tap-highlight-color:transparent]"
            // Keep the input focused so the phone keyboard stays open.
            onClick={(event) => {
              onChange("");
              event.currentTarget.closest("label")?.querySelector("input")?.focus();
            }}
            onPointerDown={(event) => event.preventDefault()}
            type="button"
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-ink-3">
              <svg
                aria-hidden="true"
                fill="none"
                height="10"
                stroke="white"
                strokeLinecap="round"
                strokeWidth="3.2"
                viewBox="0 0 24 24"
                width="10"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </span>
          </button>
        ) : null}
      </label>
    );

    if (!leading) {
      return field;
    }
    return (
      <div className="flex flex-none items-center border-rule border-b transition-[border-color] duration-150 ease-out has-[input:focus]:border-ink">
        <div className="flex h-12 items-center pl-2">
          {leading}
        </div>
        {field}
      </div>
    );
  }
);
