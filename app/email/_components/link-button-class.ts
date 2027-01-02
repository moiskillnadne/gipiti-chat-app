import { cn } from "@/lib/utils";

const BUTTON_CLASS =
  "inline-flex min-h-12 w-full items-center justify-center rounded-[12px] border px-5 text-center font-medium text-base [overflow-wrap:anywhere] transition-colors duration-fast ease-canon aria-disabled:opacity-60";

/** The page's button or button-like link: black, or white with a border. */
export const getLinkButtonClass = (variant: "ink" | "white"): string =>
  cn(
    BUTTON_CLASS,
    variant === "ink"
      ? "border-ink bg-ink text-paper hover:bg-ink-2"
      : "border-rule-strong bg-card text-ink hover:border-ink"
  );
