import { touchApiKeyLastUsed } from "@/server/modules/api-keys/queries/touch-api-key-last-used";

/**
 * Records that a key was just used. The write is conditional (at most once
 * per `LAST_USED_WRITE_INTERVAL_MS` per key), so it is safe on every request;
 * it runs off the response path and must never fail a request.
 */
export const recordApiKeyUse = async (
  keyId: string,
  now: Date = new Date()
): Promise<void> => {
  try {
    await touchApiKeyLastUsed({ keyId, now });
  } catch (error) {
    // Not the key: only its id and the error's name and message.
    console.error("[public-api] could not record the key use", {
      apiKeyId: keyId,
      error: error instanceof Error ? error.message : "unknown error",
    });
  }
};
