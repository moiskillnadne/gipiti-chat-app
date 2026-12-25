import type { ChatListDto } from "@/client/shared/api/types";

/** The history pages with one chat in another project. */
export const withChatProject = (
  pages: ChatListDto[] | undefined,
  chatId: string,
  projectId: string | null
): ChatListDto[] | undefined =>
  pages?.map((page) => ({
    ...page,
    items: page.items.map((chat) =>
      chat.id === chatId ? { ...chat, projectId } : chat
    ),
  }));

export type MoveDirection = "in" | "out" | "between";

/** How a move is reported; null when the chat stayed where it was. */
export const getMoveDirection = (
  fromProjectId: string | null,
  toProjectId: string | null
): MoveDirection | null => {
  if (fromProjectId === toProjectId) {
    return null;
  }
  if (!fromProjectId) {
    return "in";
  }

  return toProjectId ? "between" : "out";
};
