/**
 * The first message of a chat started on a project page. The page keeps it here
 * and navigates to `/chat/<id>`; that chat takes it, once, and sends it. Kept
 * in memory and in `sessionStorage`, so it also survives a navigation that
 * became a full page load. Plain functions that never throw.
 */

import type { ChatMessage } from "@/lib/types";

export type ProjectHandover = {
  projectId: string;
  parts: ChatMessage["parts"];
};

type StoredHandover = ProjectHandover & { createdAt: number };

/**
 * After this long nothing is sent: the navigation did not happen, and a chat
 * opened much later must not send by itself. The text is still its draft.
 */
export const HANDOVER_TTL_MS = 2 * 60 * 1000;

const handoverKey = (chatId: string): string => `project-handover:${chatId}`;
const draftChatKey = (projectId: string): string =>
  `project-draft-chat:${projectId}`;

const stashed = new Map<string, StoredHandover>();

const readStorage = (key: string): string | null => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    // Storage blocked: the memory copy is all there is.
    return null;
  }
};

const writeStorage = (key: string, value: string | null): void => {
  try {
    if (value === null) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Storage blocked or full: a full page load then loses the hand-over, and
    // the chat shows the saved draft instead.
  }
};

const isStoredHandover = (value: unknown): value is StoredHandover => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { projectId, parts, createdAt } = value as Partial<StoredHandover>;

  return (
    typeof projectId === "string" &&
    Array.isArray(parts) &&
    typeof createdAt === "number"
  );
};

const parseHandover = (stored: string | null): StoredHandover | null => {
  if (!stored) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(stored);

    return isStoredHandover(value) ? value : null;
  } catch {
    return null;
  }
};

/**
 * The id of the chat the project page would start, the same one after a reload,
 * so that the text typed for it comes back.
 */
export const readDraftChatId = (
  projectId: string,
  createId: () => string
): string => {
  const saved = readStorage(draftChatKey(projectId));
  if (saved) {
    return saved;
  }
  const chatId = createId();
  writeStorage(draftChatKey(projectId), chatId);

  return chatId;
};

/** The chat left the project page: the next visit starts another one. */
export const releaseDraftChatId = (projectId: string, chatId: string): void => {
  if (readStorage(draftChatKey(projectId)) === chatId) {
    writeStorage(draftChatKey(projectId), null);
  }
};

export const stashProjectHandover = (
  chatId: string,
  handover: ProjectHandover,
  now: number = Date.now()
): void => {
  const stored: StoredHandover = { ...handover, createdAt: now };
  stashed.set(chatId, stored);
  writeStorage(handoverKey(chatId), JSON.stringify(stored));
};

/**
 * The hand-over of `chatId`, removed before it is returned: a second call, a
 * reload, or going back and forward finds nothing.
 */
export const takeProjectHandover = (
  chatId: string,
  now: number = Date.now()
): ProjectHandover | null => {
  const stored =
    stashed.get(chatId) ?? parseHandover(readStorage(handoverKey(chatId)));
  stashed.delete(chatId);
  writeStorage(handoverKey(chatId), null);
  if (!stored || now - stored.createdAt > HANDOVER_TTL_MS) {
    return null;
  }
  releaseDraftChatId(stored.projectId, chatId);

  return { projectId: stored.projectId, parts: stored.parts };
};
