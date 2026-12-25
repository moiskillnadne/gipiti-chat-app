import { createKeyedQueue } from "../model/keyed-queue";

export type ChatMove = {
  chatId: string;
  fromProjectId: string | null;
  toProjectId: string | null;
  /** For a chat whose first message is out: resolves when the server has it. */
  whenStored?: () => Promise<boolean>;
  /** Takes the place of the port's: the caller reports the failure itself. */
  onFailed?: (error: unknown) => void;
  /** Takes the place of the port's: a batch reads the lists again once. */
  onSettled?: () => void;
};

export type MoveOutcome = {
  /** False when the server has no such chat: the choice is only the page's. */
  isStored: boolean;
};

export type ChatMoverPorts = {
  update: (chatId: string, projectId: string | null) => Promise<unknown>;
  /** Shows the chat in this project, wherever the chat is drawn. */
  show: (chatId: string, projectId: string | null) => void;
  /** Stops overriding what the page itself holds. */
  forget: (chatId: string) => void;
  onMoved: (fromProjectId: string | null, toProjectId: string | null) => void;
  onFailed: (error: unknown) => void;
  /** Nothing of this chat is waiting any more: read the lists again. */
  onSettled: () => void;
};

type ChatState = {
  /** The project the server holds. */
  confirmed: string | null;
  pending: number;
};

/**
 * Moves chats between projects. A move shows at once; the moves of one chat go
 * to the server one after another, and when the last one ends the chat shows
 * what the server holds, which takes a refused move back.
 */
export const createChatMover = (
  ports: ChatMoverPorts
): ((move: ChatMove) => Promise<MoveOutcome>) => {
  const queue = createKeyedQueue();
  const states = new Map<string, ChatState>();

  return async (move) => {
    const { chatId, fromProjectId, toProjectId, whenStored } = move;
    const state = states.get(chatId) ?? {
      confirmed: fromProjectId,
      pending: 0,
    };
    states.set(chatId, state);
    state.pending += 1;
    ports.show(chatId, toProjectId);

    const isStored = await queue.run(chatId, String(toProjectId), async () => {
      if (whenStored && !(await whenStored())) {
        return false;
      }
      try {
        await ports.update(chatId, toProjectId);
        const movedFrom = state.confirmed;
        state.confirmed = toProjectId;
        ports.onMoved(movedFrom, toProjectId);
      } catch (error) {
        (move.onFailed ?? ports.onFailed)(error);
      }

      return true;
    });

    state.pending -= 1;
    if (state.pending === 0) {
      states.delete(chatId);
      if (isStored) {
        ports.show(chatId, state.confirmed);
        (move.onSettled ?? ports.onSettled)();
      } else {
        ports.forget(chatId);
      }
    }

    return { isStored };
  };
};
