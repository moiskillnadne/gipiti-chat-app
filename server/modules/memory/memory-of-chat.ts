/** Which memory a chat is read into. */
export type MemoryScope = {
  userId: string;
  /** Null is the account memory. */
  projectId: string | null;
};

/**
 * The one place that decides a chat's memory: a chat of a project goes to the
 * project's memory, any other chat to the account memory. A turn with a
 * project picked for it alone belongs to neither: its caller schedules
 * nothing.
 */
export const memoryOfChat = ({
  userId,
  projectId,
}: MemoryScope): MemoryScope => ({ userId, projectId });

export const scopeNameOf = ({
  projectId,
}: Pick<MemoryScope, "projectId">): "project" | "account" =>
  projectId ? "project" : "account";
