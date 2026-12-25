/**
 * - `draft`: nothing was sent, the server has no such chat.
 * - `sending`: the request that creates the chat is out.
 * - `unsure`: that request failed; the server may still have the chat.
 * - `stored`: the server has the chat.
 */
export type ChatStorageStatus = "draft" | "sending" | "unsure" | "stored";

type ChatStoragePorts = {
  /** Asks the server whether it has the chat; false when it cannot be told. */
  findIsStored: () => Promise<boolean>;
  /** Called once, when a chat that was not stored turns out to be. */
  onStored: () => void;
};

export type ChatStorage = {
  getStatus: () => ChatStorageStatus;
  sendStarted: () => void;
  sendAccepted: () => void;
  sendFailed: () => Promise<void>;
  /** Waits for a send that is out; true when the server has the chat. */
  whenStored: () => Promise<boolean>;
};

type Deferred = {
  promise: Promise<boolean>;
  resolve: (isStored: boolean) => void;
};

const createDeferred = (): Deferred => {
  let resolve: Deferred["resolve"] = () => {
    // Replaced by the promise below before anyone can call it.
  };
  const promise = new Promise<boolean>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
};

/** Whether the server has the chat of one chat page. */
export const createChatStorage = (
  isInitiallyStored: boolean,
  { findIsStored, onStored }: ChatStoragePorts
): ChatStorage => {
  let status: ChatStorageStatus = isInitiallyStored ? "stored" : "draft";
  let pending: Deferred | null = null;

  const markStored = (): void => {
    pending?.resolve(true);
    pending = null;
    if (status !== "stored") {
      status = "stored";
      onStored();
    }
  };

  return {
    getStatus: () => status,
    sendStarted: () => {
      if (status === "draft" || status === "unsure") {
        status = "sending";
        pending = createDeferred();
      }
    },
    sendAccepted: markStored,
    sendFailed: async () => {
      if (status !== "sending") {
        return;
      }
      const isStored = await findIsStored();
      // The answer may have arrived by another way meanwhile.
      if (status !== "sending") {
        return;
      }
      if (isStored) {
        markStored();
        return;
      }
      status = "unsure";
      pending?.resolve(false);
      pending = null;
    },
    whenStored: async () => {
      if (status === "sending" && pending) {
        return pending.promise;
      }
      if (status === "unsure" && (await findIsStored())) {
        markStored();
      }

      return status === "stored";
    },
  };
};
