import { FolderInput } from "lucide-react";
import Link from "next/link";
import { memo, useRef } from "react";
import type { ChatDto, ProjectDto } from "@/client/shared/api/types";
import { ChatProjectMark } from "@/components/projects/sidebar/chat-project-mark";
import {
  OVERFLOW_TOOLTIP_CONTENT_CLASS,
  useOverflowTooltip,
} from "@/hooks/use-overflow-tooltip";
import { useTranslations } from "@/lib/i18n/translate";
import { MoreHorizontalIcon, TrashIcon } from "./icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "./ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const TITLE_TOOLTIP_DELAY_MS = 400;

// Touch screens get no hover tooltip, so there the title wraps to its full length.
const TOUCH_WRAP_CLASSES =
  "[@media(hover:none)]:h-auto [@media(hover:none)]:min-h-8 [@media(hover:none)]:[&>span:last-child]:!overflow-visible [@media(hover:none)]:[&>span:last-child]:!whitespace-normal";

const PureChatItem = ({
  chat,
  isActive,
  onDelete,
  onMove,
  project,
  setOpenMobile,
}: {
  chat: ChatDto;
  isActive: boolean;
  onDelete: (chatId: string) => void;
  /** Redesigned projects only: asks which project the chat goes to. */
  onMove?: (chatId: string, menuButton: HTMLButtonElement | null) => void;
  /** The chat's project, drawn as a mark in its colour. */
  project?: ProjectDto;
  setOpenMobile: (open: boolean) => void;
}) => {
  const tCommon = useTranslations("common.buttons");
  const tSidebar = useTranslations("chat.sidebar");
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { isMobile } = useSidebar();
  const titleTooltip = useOverflowTooltip();

  return (
    <SidebarMenuItem>
      {/* The full title shows on hover and keyboard focus, only when the ellipsis hides part of it. */}
      <Tooltip
        delayDuration={TITLE_TOOLTIP_DELAY_MS}
        onOpenChange={titleTooltip.onOpenChange}
        open={titleTooltip.isOpen}
      >
        <TooltipTrigger asChild>
          <SidebarMenuButton
            asChild
            className={`data-[active=true]:bg-card data-[active=true]:shadow-sm ${TOUCH_WRAP_CLASSES}`}
            isActive={isActive}
          >
            <Link
              href={`/chat/${chat.id}`}
              onClick={() => setOpenMobile(false)}
            >
              {project ? <ChatProjectMark project={project} /> : null}
              <span
                className="min-w-0 [overflow-wrap:anywhere]"
                ref={titleTooltip.textRef}
              >
                {chat.title}
              </span>
            </Link>
          </SidebarMenuButton>
        </TooltipTrigger>
        {/* Beside the full-width mobile sheet there is no room, so it opens below there. */}
        <TooltipContent
          align="start"
          className={OVERFLOW_TOOLTIP_CONTENT_CLASS}
          side={isMobile ? "bottom" : "right"}
        >
          {chat.title}
        </TooltipContent>
      </Tooltip>

      <DropdownMenu modal={true}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction
            className="mr-0.5 size-[22px] rounded-sm text-ink-3 hover:bg-paper hover:text-ink data-[state=open]:bg-paper data-[state=open]:text-ink"
            ref={menuButtonRef}
            showOnHover={!isActive}
          >
            <MoreHorizontalIcon />
            <span className="sr-only">More</span>
          </SidebarMenuAction>
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="end"
          className="min-w-[160px] rounded-md border-rule p-1 shadow-md"
          side="bottom"
        >
          {onMove ? (
            <DropdownMenuItem
              className="cursor-pointer gap-2 rounded-sm px-2.5 py-1.5 text-[13px] [@media(pointer:coarse)]:min-h-11"
              onSelect={() => onMove(chat.id, menuButtonRef.current)}
            >
              <FolderInput aria-hidden="true" className="size-4" />
              <span>{tSidebar("moveToProject")}</span>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            className="cursor-pointer gap-2 rounded-sm px-2.5 py-1.5 text-[13px] text-danger-ink focus:bg-danger-soft focus:text-danger-ink"
            onSelect={() => onDelete(chat.id)}
          >
            <TrashIcon />
            <span>{tCommon("delete")}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
};

export const ChatItem = memo(PureChatItem, (prevProps, nextProps) => {
  if (
    prevProps.isActive !== nextProps.isActive ||
    prevProps.chat.id !== nextProps.chat.id ||
    prevProps.chat.title !== nextProps.chat.title ||
    prevProps.project !== nextProps.project ||
    prevProps.onMove !== nextProps.onMove
  ) {
    return false;
  }
  return true;
});
