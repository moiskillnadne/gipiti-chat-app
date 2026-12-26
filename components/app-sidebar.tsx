"use client";

import { Library, Plug } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { User } from "next-auth";
import { type ReactNode, useRef, useState } from "react";
import { FolderIcon, PlusIcon, TrashIcon } from "@/components/icons";
import { SidebarProjects } from "@/components/projects/sidebar/sidebar-projects";
import { SidebarHistory } from "@/components/sidebar-history";
import { SidebarUserNav } from "@/components/sidebar-user-nav";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useDeleteAllChats } from "@/components/use-delete-all-chats";
import { useNewChat } from "@/components/use-new-chat";
import { MemoryFlagProvider } from "@/contexts/memory-flag-context";
import { useTranslations } from "@/lib/i18n/translate";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

type AppSidebarProps = {
  user: User | undefined;
  /** Shows the way to the page where services are connected. */
  isIntegrationsEnabled?: boolean;
  /** Comes from the server, which knows whether memory is on for the user. */
  memoryNavItem?: ReactNode;
};

export function AppSidebar({
  user,
  isIntegrationsEnabled = false,
  memoryNavItem,
}: AppSidebarProps) {
  const t = useTranslations("chat.sidebar");
  const tCommon = useTranslations("common.buttons");
  const tProjects = useTranslations("projects");
  const tPrompts = useTranslations("promptLibrary");
  const tIntegrations = useTranslations("integrations");
  const router = useRouter();
  const { setOpenMobile } = useSidebar();
  const openNewChat = useNewChat();
  const deleteAllChats = useDeleteAllChats();
  const [showDeleteAllDialog, setShowDeleteAllDialog] = useState(false);
  const deleteAllButtonRef = useRef<HTMLButtonElement>(null);

  const handleDeleteAll = async () => {
    const areChatsDeleted = await deleteAllChats();

    if (areChatsDeleted) {
      router.push("/");
      setShowDeleteAllDialog(false);
    }
  };

  return (
    <MemoryFlagProvider>
      <Sidebar className="group-data-[side=left]:border-r-0">
        <SidebarHeader className="px-3 pt-4 pb-2">
          <div className="flex items-center justify-between">
            <Link
              className="flex items-center"
              href="/"
              onClick={() => {
                setOpenMobile(false);
              }}
            >
              <span className="cursor-pointer rounded-sm px-2 py-0.5 font-medium text-ink text-lg tracking-tight hover:bg-paper-3">
                GIPITI
              </span>
            </Link>
            {user && (
              <Tooltip>
                <TooltipTrigger asChild>
                  {/* The tooltip repeats the name, so it must not also become the description */}
                  <Button
                    aria-describedby={undefined}
                    aria-label={t("deleteAllChats")}
                    className="size-[26px] rounded-sm p-0 text-ink-3 hover:bg-paper-3 hover:text-ink"
                    onClick={() => setShowDeleteAllDialog(true)}
                    ref={deleteAllButtonRef}
                    type="button"
                    variant="ghost"
                  >
                    <TrashIcon size={14} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent align="end" className="hidden md:block">
                  {t("deleteAllChats")}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </SidebarHeader>

        <div className="px-3 pb-2">
          <SidebarMenuButton
            className="mb-3 h-10 gap-2.5 rounded-md border border-rule bg-card px-3 font-medium text-[14px] shadow-sm hover:border-rule-strong hover:bg-card"
            onClick={openNewChat}
          >
            <PlusIcon size={16} />
            <span>{t("newChat")}</span>
          </SidebarMenuButton>

          <SidebarMenu className="gap-px">
            <SidebarMenuItem>
              <SidebarMenuButton
                className="h-9 gap-2.5 rounded-sm px-3 text-[13px] text-ink-2 hover:bg-paper-3 hover:text-ink"
                onClick={() => {
                  setOpenMobile(false);
                  router.push("/projects");
                }}
              >
                <FolderIcon size={14} />
                <span>{tProjects("title")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                className="h-9 gap-2.5 rounded-sm px-3 text-[13px] text-ink-2 hover:bg-paper-3 hover:text-ink"
                onClick={() => {
                  setOpenMobile(false);
                  router.push("/prompts");
                }}
              >
                <Library className="size-3.5" />
                <span>{tPrompts("managePrompts")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {isIntegrationsEnabled ? (
              <SidebarMenuItem>
                <SidebarMenuButton
                  className="h-9 gap-2.5 rounded-sm px-3 text-[13px] text-ink-2 hover:bg-paper-3 hover:text-ink"
                  onClick={() => {
                    setOpenMobile(false);
                    router.push("/integrations");
                  }}
                >
                  <Plug className="size-3.5" />
                  <span>{tIntegrations("title")}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ) : null}
            {user ? memoryNavItem : null}
          </SidebarMenu>
        </div>

        <SidebarContent className="px-3">
          {user ? <SidebarProjects /> : null}
          <SidebarHistory user={user} />
        </SidebarContent>

        <SidebarFooter className="p-0">
          {user && <SidebarUserNav user={user} />}
        </SidebarFooter>
      </Sidebar>

      <AlertDialog
        onOpenChange={setShowDeleteAllDialog}
        open={showDeleteAllDialog}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            // Opened from state, not a Trigger, so Radix has no element to return focus to
            event.preventDefault();
            deleteAllButtonRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteAllDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("deleteAllDialogDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteAll}>
              {t("deleteAllButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </MemoryFlagProvider>
  );
}
