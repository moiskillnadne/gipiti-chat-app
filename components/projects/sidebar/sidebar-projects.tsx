"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef } from "react";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useChatMoves } from "@/contexts/chat-moves-context";
import { useProject } from "@/contexts/project-context";
import { useTranslations } from "@/lib/i18n/translate";
import { ProjectTile } from "../project-tile";
import { buildSidebarProjects } from "./sidebar-data";
import { SidebarProjectChats } from "./sidebar-project-chats";
import { SIDEBAR_ROW_CLASS_NAME } from "./sidebar-row";

/** A navigation made from a dialog of the sidebar closes the phone's menu. */
const useCloseMenuOnNavigation = (pathname: string): void => {
  const { setOpenMobile } = useSidebar();
  const previousPathRef = useRef(pathname);

  useEffect(() => {
    if (previousPathRef.current !== pathname) {
      previousPathRef.current = pathname;
      setOpenMobile(false);
    }
  }, [pathname, setOpenMobile]);
};

/** Pinned projects, and under the open chat's project its latest chats. */
export function SidebarProjects() {
  const t = useTranslations("chat.sidebar");
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const { projects } = useProject();
  const { openChat } = useChatMoves();
  const idPrefix = useId();
  const { rows, hasMore, hasPinned } = buildSidebarProjects(
    projects,
    openChat?.projectId ?? null
  );
  useCloseMenuOnNavigation(pathname);

  if (rows.length === 0) {
    return null;
  }

  const heading = hasPinned ? t("pinnedProjects") : t("chatProject");
  const close = (): void => setOpenMobile(false);

  return (
    <SidebarGroup data-testid="sidebar-projects">
      <h2 className="px-3 py-1.5 font-mono text-[10px] text-ink-3 uppercase tracking-[0.1em]">
        {heading}
      </h2>
      <SidebarGroupContent>
        <SidebarMenu className="gap-px">
          {rows.map((project) => (
            <SidebarMenuItem key={project.id}>
              <SidebarMenuButton
                asChild
                className={SIDEBAR_ROW_CLASS_NAME}
                isActive={pathname === `/projects/${project.id}`}
              >
                <Link href={`/projects/${project.id}`} onClick={close}>
                  <ProjectTile
                    projectId={project.id}
                    size="dot"
                    swatch={project.swatch}
                  />
                  <span className="min-w-0" id={`${idPrefix}${project.id}`}>
                    {project.name}
                  </span>
                </Link>
              </SidebarMenuButton>
              {project.id === openChat?.projectId ? (
                <SidebarProjectChats
                  activeChatId={openChat.chatId}
                  labelId={`${idPrefix}${project.id}`}
                  onNavigate={close}
                  projectId={project.id}
                />
              ) : null}
            </SidebarMenuItem>
          ))}
          {hasMore ? (
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                className={`${SIDEBAR_ROW_CLASS_NAME} pl-8 text-ink-3`}
              >
                <Link href="/projects" onClick={close}>
                  <span>{t("allProjects")}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ) : null}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
