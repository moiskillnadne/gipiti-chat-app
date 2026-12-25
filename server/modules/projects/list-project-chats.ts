import {
  listProjectChatsPage,
  type ProjectChatPageArgs,
  type ProjectChatPageRow,
} from "@/server/modules/chat/queries/list-project-chats-page";
import { getProjectOwnedByUser } from "@/server/modules/projects/queries/get-project-owned-by-user";

export type ListProjectChatsResult =
  /** A next page exists when `hasMore`; it starts after the last of `chats`. */
  | { status: "ok"; chats: ProjectChatPageRow[]; hasMore: boolean }
  /** No such project, or it is another user's. An archived one is listed. */
  | { status: "project_not_found" };

export const listProjectChats = async (
  args: ProjectChatPageArgs
): Promise<ListProjectChatsResult> => {
  const { projectId, userId } = args;
  if (!(await getProjectOwnedByUser({ projectId, userId }))) {
    return { status: "project_not_found" };
  }

  const page = await listProjectChatsPage(args);

  return { status: "ok", chats: page.rows, hasMore: page.hasMore };
};
