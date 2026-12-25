import type { ChatDto, ChatListDto } from "@/client/shared/api/types";

/** When a chat was last active, as the server orders a project's chats. */
const getActivityTime = (chat: ChatDto): number =>
  Date.parse(chat.lastMessageAt ?? chat.createdAt);

/**
 * The chats shown once the first page was read again. What the page holds is
 * the truth for its span of time; of the chats read before, only those older
 * than the page stay, so a chat that moved up is not shown twice and one that
 * left the span is gone.
 */
export const mergeFirstPage = (
  page: ChatListDto,
  known: readonly ChatDto[]
): ChatDto[] => {
  const last = page.items.at(-1);
  if (page.nextCursor === null || !last) {
    return page.items;
  }
  const pageIds = new Set(page.items.map((chat) => chat.id));
  const boundary = getActivityTime(last);

  return [
    ...page.items,
    ...known.filter(
      (chat) => !pageIds.has(chat.id) && getActivityTime(chat) < boundary
    ),
  ];
};

/** A later page after the chats already shown, without repeats. */
export const appendPage = (
  known: readonly ChatDto[],
  items: readonly ChatDto[]
): ChatDto[] => {
  const knownIds = new Set(known.map((chat) => chat.id));

  return [...known, ...items.filter((chat) => !knownIds.has(chat.id))];
};

/**
 * The chats still in this project: a move made in this tab shows before the
 * server is asked again.
 */
export const filterProjectChats = (
  chats: readonly ChatDto[],
  projectId: string,
  movedProjects: ReadonlyMap<string, string | null>,
  hiddenIds: ReadonlySet<string>
): ChatDto[] =>
  chats.filter((chat) => {
    const movedTo = movedProjects.get(chat.id);

    return (
      !hiddenIds.has(chat.id) &&
      (movedTo === undefined || movedTo === projectId)
    );
  });

/** The project a chat is in now, a move of this tab included. */
export const getChatProjectId = (
  chat: ChatDto,
  movedProjects: ReadonlyMap<string, string | null>
): string | null => {
  const movedTo = movedProjects.get(chat.id);

  return movedTo === undefined ? chat.projectId : movedTo;
};

/** The chats that can be added to a project: those not in it. */
export const filterAddableChats = (
  chats: readonly ChatDto[],
  projectId: string,
  movedProjects: ReadonlyMap<string, string | null>
): ChatDto[] =>
  chats.filter((chat) => getChatProjectId(chat, movedProjects) !== projectId);
