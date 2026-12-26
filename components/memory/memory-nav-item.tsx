"use client";

import { Brain } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { SIDEBAR_ROW_CLASS_NAME } from "@/components/projects/sidebar/sidebar-row";
import {
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useEnableMemoryFlag } from "@/contexts/memory-flag-context";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

/** The sidebar's way to the memory screen; drawn only while the flag is on. */
export function MemoryNavItem() {
  const t = useTranslations("memory");
  const { setOpenMobile } = useSidebar();
  const isActive = usePathname() === "/memory";
  useEnableMemoryFlag();

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        className={cn(
          "h-9 gap-2.5 rounded-sm px-3 text-[13px] text-ink-2 hover:bg-paper-3 hover:text-ink",
          SIDEBAR_ROW_CLASS_NAME
        )}
        isActive={isActive}
      >
        <Link
          aria-current={isActive ? "page" : undefined}
          href="/memory"
          onClick={() => setOpenMobile(false)}
        >
          <Brain className="size-3.5" />
          <span>{t("title")}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
