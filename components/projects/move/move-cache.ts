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

/** A chat moved since the layout mounted. */
export type MovedProject = {
  /** Every project the chat was moved out of; a page may still hold one. */
  from: (string | null)[];
  to: string | null;
};

export const recordMove = (
  previous: MovedProject | undefined,
  fromProjectId: string | null,
  toProjectId: string | null
): MovedProject => ({
  // A move that goes on from the last one keeps what came before it.
  from:
    previous?.to === fromProjectId
      ? [...previous.from, fromProjectId]
      : [fromProjectId],
  to: toProjectId,
});

/**
 * The project of a chat page. A move made here wins only while the page still
 * holds a project the chat was moved out of: anything else is newer than it.
 */
export const applyMovedProject = (
  moved: MovedProject | undefined,
  pageProjectId: string | null
): string | null =>
  moved?.from.includes(pageProjectId) ? moved.to : pageProjectId;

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
