/** The window's buttons: 48 px, radius 12 (DESIGN.md, D1). */
const BASE =
  "flex min-h-12 w-full items-center justify-center rounded-[12px] border px-3.5 py-1.5 text-center font-medium text-[15px] leading-5 transition-[background-color,transform] duration-fast ease-canon active:scale-[0.98] disabled:opacity-55 aria-disabled:opacity-55";

export const PRIMARY_BUTTON = `${BASE} border-ink bg-ink text-paper hover:bg-ink-2`;

export const OUTLINE_BUTTON = `${BASE} border-rule-strong bg-card text-ink hover:bg-paper-3`;
