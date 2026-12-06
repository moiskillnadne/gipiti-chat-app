/**
 * Whether a chat has a model of its own. Locked: picking another model opens a
 * new chat. Confirmed: the server named the chat's model (it was bound when the
 * chat loaded, or a stream or a recovered answer carried it), so nothing the
 * client does can free the chat again.
 */
export type ModelLockState = {
  isLocked: boolean;
  isConfirmed: boolean;
};

export type ModelLockEvent =
  /** A request is going out: the chat takes the model it is sent with. */
  | { type: "send_prepared" }
  /** A failed send was taken back; `isChatEmptyAgain`: no messages are left. */
  | { type: "send_undone"; isChatEmptyAgain: boolean }
  /** The server said which model answers this chat. */
  | { type: "model_adopted" };

export const createModelLock = (
  boundModelId: string | null
): ModelLockState => {
  const isBound = boundModelId !== null;
  return { isLocked: isBound, isConfirmed: isBound };
};

export const reduceModelLock = (
  state: ModelLockState,
  event: ModelLockEvent
): ModelLockState => {
  switch (event.type) {
    case "send_prepared":
      return state.isLocked ? state : { ...state, isLocked: true };
    case "send_undone":
      // Only a chat with no messages left is new again; one that still has
      // messages keeps its model.
      return event.isChatEmptyAgain && !state.isConfirmed
        ? { ...state, isLocked: false }
        : state;
    case "model_adopted":
      return { isLocked: true, isConfirmed: true };
    default:
      return state;
  }
};
