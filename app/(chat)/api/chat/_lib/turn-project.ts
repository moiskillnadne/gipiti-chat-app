import type { Chat, Project } from "@/server/db/schema";

/**
 * Where the project of a turn comes from:
 * - `bound`: the project stored on the chat;
 * - `new_chat`: `projectId` of the request that creates the chat, which binds it;
 * - `selected`: `selectedProjectId` of the request, for this turn only.
 */
export type TurnProjectSource = "bound" | "new_chat" | "selected";

export type TurnProjectCandidate = {
  projectId: string;
  source: TurnProjectSource;
};

/**
 * The one project to read for a turn, before it is checked, or null when the
 * turn names none. A chat's own project wins over anything in the request, and
 * `projectId` counts only while the chat is being created.
 */
export const pickTurnProject = ({
  existingChat,
  projectId,
  selectedProjectId,
}: {
  existingChat: Pick<Chat, "projectId"> | null;
  projectId: string | undefined;
  selectedProjectId: string | undefined;
}): TurnProjectCandidate | null => {
  if (existingChat?.projectId) {
    return { projectId: existingChat.projectId, source: "bound" };
  }
  if (!existingChat && projectId) {
    return { projectId, source: "new_chat" };
  }
  return selectedProjectId
    ? { projectId: selectedProjectId, source: "selected" }
    : null;
};

/**
 * Whether the project that was read may serve the turn. It must be the
 * caller's on every turn. An archived project takes no new chats, but keeps
 * serving the chats it already has.
 */
export const acceptTurnProject = <
  Candidate extends Pick<Project, "userId" | "archivedAt">,
>({
  project,
  source,
  userId,
}: {
  project: Candidate | undefined;
  source: TurnProjectSource;
  userId: string;
}): Candidate | null => {
  if (!project || project.userId !== userId) {
    return null;
  }
  if (source === "new_chat" && project.archivedAt) {
    return null;
  }
  return project;
};
