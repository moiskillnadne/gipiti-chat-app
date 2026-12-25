export type SendWatcher = {
  sendAccepted: () => void;
  sendFailed: () => Promise<void>;
};

/**
 * Tells how the chat's POST ended. The wrapped fetch rejects for a refused
 * request too (`fetchWithErrorHandlers`), so an answer means the server took it.
 */
export const watchSend =
  (baseFetch: typeof fetch, watcher: SendWatcher): typeof fetch =>
  async (input, init) => {
    if ((init?.method ?? "GET").toUpperCase() !== "POST") {
      return baseFetch(input, init);
    }
    try {
      const response = await baseFetch(input, init);
      watcher.sendAccepted();

      return response;
    } catch (error) {
      // Not awaited: the chat shows its error at once.
      watcher.sendFailed().catch(() => {
        // The check never rejects; a later move asks again.
      });
      throw error;
    }
  };
