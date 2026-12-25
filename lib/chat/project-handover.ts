/**
 * The first message of a chat started on a project page. The page keeps it here
 * and navigates to `/chat/<id>`; that chat takes it, once, and sends it. Kept
 * in memory and in `sessionStorage`, so it also survives a navigation that
 * became a full page load. Plain functions that never throw.
 */

import { writeInputDraft } from "@/lib/chat/input-draft";
import type { ChatMessage } from "@/lib/types";

export type ProjectHandover = {
  projectId: string;
  /** The id the project page's composer keeps its unsent text under. */
  draftChatId: string;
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
/** The chat a project's last hand-over waits for. */
const pendingKey = (projectId: string): string =>
  `project-handover-chat:${projectId}`;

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
  const { projectId, draftChatId, parts, createdAt } =
    value as Partial<StoredHandover>;

  return (
    typeof projectId === "string" &&
    typeof draftChatId === "string" &&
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
 * The id the project page's composer keeps its unsent text under, the same one
 * after a reload, so that the text comes back. It is never the id of a chat: a
 * duplicated tab has a copy of it, so every send takes a fresh id.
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

/** The content left the project page: the next visit starts with none. */
export const releaseDraftChatId = (
  projectId: string,
  draftChatId: string
): void => {
  if (readStorage(draftChatKey(projectId)) === draftChatId) {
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
  writeStorage(pendingKey(handover.projectId), chatId);
};

type ProjectSend = ProjectHandover & { text: string };

/**
 * Hands a message of a project page over to a new chat and returns that chat's
 * id. The text is its draft too, so it shows there if it is not sent.
 */
export const handOverToNewChat = (
  { text, ...handover }: ProjectSend,
  createId: () => string
): string => {
  const chatId = createId();
  stashProjectHandover(chatId, handover);
  writeInputDraft(chatId, text);

  return chatId;
};

const removeHandover = (chatId: string): void => {
  stashed.delete(chatId);
  writeStorage(handoverKey(chatId), null);
};

/**
 * Gives up a hand-over that was never taken: the user is back on the project
 * page, so an old message must not send itself later.
 */
export const dropProjectHandover = (projectId: string): void => {
  const chatId = readStorage(pendingKey(projectId));
  writeStorage(pendingKey(projectId), null);
  if (chatId) {
    removeHandover(chatId);
    writeInputDraft(chatId, "");
  }
  for (const [stashedId, handover] of stashed) {
    if (handover.projectId === projectId) {
      removeHandover(stashedId);
    }
  }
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
  removeHandover(chatId);
  if (!stored) {
    return null;
  }
  const { createdAt, ...handover } = stored;
  releaseDraftChatId(handover.projectId, handover.draftChatId);
  if (readStorage(pendingKey(handover.projectId)) === chatId) {
    writeStorage(pendingKey(handover.projectId), null);
  }

  return now - createdAt > HANDOVER_TTL_MS ? null : handover;
};
