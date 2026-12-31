import { fetchWithDeadline } from "@/server/http/fetch-with-deadline";

/**
 * Public by design: it proves ownership of the host by being served at
 * `/<key>.txt` (`public/`). Changing it means renaming that file too.
 */
export const INDEXNOW_KEY = "fc4973e9e576d632c4a64aba6a2a622c";

const INDEXNOW_ENDPOINT = "https://yandex.com/indexnow";
const INDEXNOW_HOST = "gipiti.ru";
const INDEXNOW_TIMEOUT_MS = 10_000;

/** Received, but Yandex has not checked the key yet. */
export const INDEXNOW_KEY_PENDING_STATUS = 202;

const ACCEPTED_STATUSES: readonly number[] = [200, INDEXNOW_KEY_PENDING_STATUS];

export class IndexNowRejectedError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`IndexNow answered ${status}`);
    this.name = "IndexNowRejectedError";
    this.status = status;
  }
}

/**
 * Tells Yandex that these pages of the site are new or changed. One request
 * takes up to 10 000 addresses, far above what the site has. Returns the status
 * of an accepted request: 200, or 202 while the key is unchecked.
 */
export const submitToIndexNow = async (
  urls: readonly string[]
): Promise<number> => {
  const status = await fetchWithDeadline({
    url: INDEXNOW_ENDPOINT,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: INDEXNOW_HOST,
        key: INDEXNOW_KEY,
        urlList: urls,
      }),
    },
    operation: "indexnow.submit",
    timeoutMs: INDEXNOW_TIMEOUT_MS,
    read: (response) => Promise.resolve(response.status),
  });

  if (!ACCEPTED_STATUSES.includes(status)) {
    throw new IndexNowRejectedError(status);
  }

  return status;
};
