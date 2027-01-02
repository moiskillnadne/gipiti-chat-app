"use client";

import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useState } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import type { StepChats } from "@/lib/messages/answer-steps/assign-chats";
import { formatChatDate } from "@/lib/messages/format-chat-date";

/** Called when a link leads away; set where the window is a sheet. */
export const ChatLinkFollowContext = createContext<(() => void) | undefined>(
  undefined
);

/** The chats a search was the first to find, as links. */
export function StepChatList({ found }: { found: StepChats }) {
  const t = useTranslations("chat.answerSteps");
  const tChats = useTranslations("chat.pastChats");
  const onFollow = useContext(ChatLinkFollowContext);
  const [now] = useState(() => new Date());
  const { chats, repeatedCount } = found;

  return (
    <div className="mt-1">
      {chats.length > 0 && (
        <ul>
          {chats.map((chat) => (
            <li key={chat.id}>
              <Link
                className="flex min-h-12 pointer-coarse:min-h-12 items-center gap-2.5 py-1 text-ink md:min-h-9"
                href={`/chat/${chat.id}`}
                onClick={onFollow}
              >
                <MessageSquare
                  aria-hidden="true"
                  className="size-4 flex-none text-ink-3"
                />
                <span className="min-w-0 flex-1 md:flex md:items-baseline md:gap-2.5">
                  <span className="line-clamp-2 text-sm leading-[19px] [overflow-wrap:anywhere] md:line-clamp-1 md:flex-1">
                    {chat.title ?? tChats("untitled")}
                  </span>
                  {chat.lastMessageAt && (
                    <span className="block text-[13px] text-ink-3 leading-[17px] md:flex-none">
                      {formatChatDate(chat.lastMessageAt, now)}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {repeatedCount > 0 && (
        <p className="mt-0.5 text-[13px] text-ink-3">
          {t("window.chatsAbove", { count: repeatedCount })}
        </p>
      )}
    </div>
  );
}
