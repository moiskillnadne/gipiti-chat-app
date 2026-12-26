"use client";

import {
  AlignLeft,
  Archive,
  ArrowDownUp,
  Check,
  MoreHorizontal,
} from "lucide-react";
import Link from "next/link";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTranslations } from "@/lib/i18n/translate";

import { parseSortOrder, type SortOrder } from "../model/list";

export const ARCHIVE_HREF = "/projects?view=archive";

const ITEM_CLASS =
  "flex min-h-12 cursor-pointer select-none items-center gap-3 rounded-[10px] px-3 text-[15px] text-ink outline-none focus:bg-accent";

const SORT_ITEMS = [
  { order: "activity", labelKey: "sortByActivity", Icon: ArrowDownUp },
  { order: "name", labelKey: "sortByName", Icon: AlignLeft },
] as const;

type SortMenuProps = {
  sortOrder: SortOrder;
  onSortOrderChange: (order: SortOrder) => void;
  /** The phone's menu: a round trigger, and the archive inside. */
  isCompact?: boolean;
  archivedCount?: number;
};

export function SortMenu({
  sortOrder,
  onSortOrderChange,
  isCompact = false,
  archivedCount,
}: SortMenuProps) {
  const t = useTranslations("projects.redesign");

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {isCompact ? (
          <button
            aria-label={t("menuLabel")}
            className="flex size-11 shrink-0 items-center justify-center rounded-[12px] border border-rule bg-card text-ink data-[state=open]:bg-paper-3"
            type="button"
          >
            <MoreHorizontal aria-hidden="true" className="size-5" />
          </button>
        ) : (
          <Button className="h-11 rounded-[14px]!" variant="outline">
            <ArrowDownUp aria-hidden="true" />
            {t(sortOrder === "name" ? "sortByName" : "sortByActivity")}
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[264px] rounded-[18px] p-2">
        <DropdownMenuPrimitive.Label className="px-3 pt-2 pb-1.5 font-medium font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">
          {t("sortHeading")}
        </DropdownMenuPrimitive.Label>
        <DropdownMenuPrimitive.RadioGroup
          onValueChange={(value) => onSortOrderChange(parseSortOrder(value))}
          value={sortOrder}
        >
          {SORT_ITEMS.map(({ order, labelKey, Icon }) => (
            <DropdownMenuPrimitive.RadioItem
              className={ITEM_CLASS}
              key={order}
              value={order}
            >
              <Icon aria-hidden="true" className="size-[18px]" />
              <span className="flex-1">{t(labelKey)}</span>
              <DropdownMenuPrimitive.ItemIndicator>
                <Check aria-hidden="true" className="size-[18px]" />
              </DropdownMenuPrimitive.ItemIndicator>
            </DropdownMenuPrimitive.RadioItem>
          ))}
        </DropdownMenuPrimitive.RadioGroup>
        {isCompact ? (
          <>
            <DropdownMenuSeparator className="mx-3 my-1.5 bg-rule" />
            <DropdownMenuItem asChild className={ITEM_CLASS}>
              <Link href={ARCHIVE_HREF}>
                <Archive aria-hidden="true" className="size-[18px]" />
                <span className="flex-1">{t("archive")}</span>
                {archivedCount ? (
                  <span className="font-mono text-ink-3 text-xs">
                    {archivedCount}
                  </span>
                ) : null}
              </Link>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
