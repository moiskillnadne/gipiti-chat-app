import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Rows drawn together as a card. With `isSidebarOnDesktop` the card turns into
 * the flat rows of the desktop column.
 */
export function SettingsGroup({
  children,
  isSidebarOnDesktop = false,
}: {
  children: ReactNode;
  isSidebarOnDesktop?: boolean;
}) {
  return (
    <ul
      className={cn(
        "overflow-hidden rounded-[16px] border border-rule bg-card",
        isSidebarOnDesktop &&
          "lg:flex lg:flex-col lg:gap-0.5 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent"
      )}
    >
      {children}
    </ul>
  );
}
