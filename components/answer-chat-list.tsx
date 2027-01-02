"use client";

import { motion, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  ChevronRight,
  MessageSquare,
  MessageSquareOff,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { AnimatedHeight } from "@/components/ui/animated-height";
import { useTranslations } from "@/lib/i18n/translate";
import { type AnswerChat, getAnswerChats } from "@/lib/messages/answer-chats";
import { formatChatDate } from "@/lib/messages/format-chat-date";
import type { ChatMessage } from "@/lib/types";

const SHOWN_CHATS = 3;

const ROW_CLASS =
  "flex min-h-[52px] w-full items-center gap-2.5 py-2 pr-3 pl-3.5 -outline-offset-2 md:min-h-11";
/** The line between rows starts where the titles do. */
const ITEM_CLASS =
  "relative not-first:before:absolute not-first:before:top-0 not-first:before:right-0 not-first:before:left-[42px] not-first:before:h-px not-first:before:bg-rule";

function ChatRow({ chat, now }: { chat: AnswerChat; now: Date }) {
  const t = useTranslations("chat.pastChats");
  const Icon = chat.isDeleted ? MessageSquareOff : MessageSquare;
  const date = chat.lastMessageAt
    ? formatChatDate(chat.lastMessageAt, now)
    : null;
  const content = (
    <>
      <Icon aria-hidden="true" className="size-[18px] flex-none text-ink-2" />
      <span className="min-w-0 flex-1 md:flex md:items-baseline md:gap-3">
        <span className="line-clamp-2 text-[15px] leading-5 [overflow-wrap:anywhere] md:line-clamp-1 md:flex-1">
          {chat.isDeleted ? t("deleted") : (chat.title ?? t("untitled"))}
        </span>
        {date && (
          <span className="block text-[13px] text-ink-3 leading-[18px] md:flex-none">
            {date}
          </span>
        )}
      </span>
    </>
  );

  if (chat.isDeleted) {
    return <div className={`${ROW_CLASS} text-ink-3`}>{content}</div>;
  }
  return (
    <Link
      className={`${ROW_CLASS} text-ink hover:bg-paper-2`}
      href={`/chat/${chat.chatId}`}
    >
      {content}
      <ChevronRight
        aria-hidden="true"
        className="size-4 flex-none text-ink-3"
      />
    </Link>
  );
}

type AnswerChatListProps = {
  parts: ChatMessage["parts"];
  /** The answer was seen being written: the list slides in. */
  isAnimated: boolean;
};

/** The past chats an answer read, under its text. */
export function AnswerChatList({ parts, isAnimated }: AnswerChatListProps) {
  const t = useTranslations("chat.pastChats");
  const headingId = useId();
  const shouldReduceMotion = useReducedMotion();
  const { chats, scope } = useMemo(() => getAnswerChats(parts), [parts]);
  const [isExpanded, setIsExpanded] = useState(false);
  const [now] = useState(() => new Date());
  const firstRevealedRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (isExpanded) {
      const row = firstRevealedRef.current;
      // A deleted chat has no link: its row takes the focus itself.
      (row?.querySelector("a") ?? row)?.focus({ preventScroll: true });
    }
  }, [isExpanded]);

  if (chats.length === 0) {
    return null;
  }

  const shown = isExpanded ? chats : chats.slice(0, SHOWN_CHATS);
  const hiddenCount = chats.length - shown.length;
  const headingKey = chats.length === 1 ? "one" : "many";

  return (
    <motion.section
      animate={{ opacity: 1, y: 0 }}
      aria-labelledby={headingId}
      className="flex w-full min-w-0 flex-col gap-1.5 md:max-w-[600px]"
      data-testid="answer-chats"
      initial={
        isAnimated ? { opacity: 0, y: shouldReduceMotion ? 0 : 8 } : false
      }
      transition={{ duration: 0.24 }}
    >
      <h3 className="text-ink-3 text-sm leading-5" id={headingId}>
        {t(scope === "project" ? "project" : headingKey)}
      </h3>
      <div className="overflow-hidden rounded-[16px] border border-rule bg-card">
        <AnimatedHeight>
          <ul>
            {shown.map((chat, index) => (
              <li
                className={ITEM_CLASS}
                key={chat.chatId}
                ref={index === SHOWN_CHATS ? firstRevealedRef : undefined}
                tabIndex={chat.isDeleted ? -1 : undefined}
              >
                <ChatRow chat={chat} now={now} />
              </li>
            ))}
            {hiddenCount > 0 && (
              <li className={ITEM_CLASS} key="more">
                <button
                  className="-outline-offset-2 flex min-h-11 w-full cursor-pointer items-center gap-2.5 pr-3 pl-[42px] text-left text-ink-2 text-sm hover:bg-paper-2"
                  onClick={() => setIsExpanded(true)}
                  type="button"
                >
                  {t("more", { count: hiddenCount })}
                  <ChevronDown
                    aria-hidden="true"
                    className="size-4 flex-none"
                  />
                </button>
              </li>
            )}
          </ul>
        </AnimatedHeight>
      </div>
    </motion.section>
  );
}
