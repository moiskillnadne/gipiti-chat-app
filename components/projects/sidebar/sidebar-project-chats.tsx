"use client";

import Link from "next/link";
import useSWR from "swr";
import { api } from "@/client/shared/api/orpc-client";
import {
  getSidebarProjectChatsKey,
  SIDEBAR_PROJECT_CHATS_LIMIT,
} from "@/client/shared/api/swr-keys";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { SIDEBAR_ROW_CLASS_NAME } from "./sidebar-row";

type SidebarProjectChatsProps = {
  projectId: string;
  projectName: string;
  activeChatId: string;
  onNavigate: () => void;
};

/** The three latest chats of a project, under its row. */
export function SidebarProjectChats({
  projectId,
  projectName,
  activeChatId,
  onNavigate,
}: SidebarProjectChatsProps) {
  const { data } = useSWR(getSidebarProjectChatsKey(projectId), () =>
    api.projects.chats.list({ projectId, limit: SIDEBAR_PROJECT_CHATS_LIMIT })
  );

  if (!data || data.items.length === 0) {
    return null;
  }

  return (
    <SidebarMenu aria-label={projectName} className="mt-px gap-px">
      {data.items.map((chat) => (
        <SidebarMenuItem key={chat.id}>
          <SidebarMenuButton
            asChild
            className={`${SIDEBAR_ROW_CLASS_NAME} pl-8`}
            isActive={chat.id === activeChatId}
          >
            <Link
              aria-current={chat.id === activeChatId ? "page" : undefined}
              href={`/chat/${chat.id}`}
              onClick={onNavigate}
              title={chat.title}
            >
              <span className="min-w-0">{chat.title}</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}
