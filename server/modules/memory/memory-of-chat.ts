/** Which memory a chat is read into. */
export type MemoryScope = {
  userId: string;
  /** Null would be the account memory, which no chat is read into yet. */
  projectId: string | null;
};

/**
 * The one place that decides a chat's memory: a chat of a project goes to the
 * project's memory. A chat outside projects gets none until the account memory
 * has its own prompt (step 3 of the memory plan).
 */
export const memoryOfChat = (chat: {
  userId: string;
  projectId: string | null;
}): MemoryScope | null =>
  chat.projectId ? { userId: chat.userId, projectId: chat.projectId } : null;
