import { isAbortError } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type { ApiOutputs } from "@/client/shared/api/types";

type CompleteUploadDto = ApiOutputs["uploads"]["complete"];

/** What an upload is for; the server applies the purpose's size and type rules. */
export type UploadPurpose = "chat_attachment" | "project_file";

/** How many files of one batch are in flight at once. */
export const UPLOAD_CONCURRENCY = 3;

/** What the store answered to the file's bytes. */
export type PutOutcome =
  | { kind: "sent"; status: number }
  | { kind: "network_error" };

/** A file the API has accepted and stored. */
export type ReadyUpload = {
  uploadId: string;
  url: string;
  name: string;
  mediaType: string;
  sizeBytes: number;
  isTruncated: boolean;
};

/**
 * How one upload ended. An expected refusal is a value, never a thrown error;
 * `error` is the API error (or the network failure) that ended it.
 * `put` is what the store answered, kept for the log: it is `null` when the
 * bytes were never sent (the start was refused).
 */
export type UploadResult =
  | { status: "ready"; file: ReadyUpload }
  | { status: "failed"; error: unknown; put: PutOutcome | null }
  | { status: "aborted" };

export type UploadFileOptions = {
  purpose: UploadPurpose;
  signal?: AbortSignal;
};

const toReadyUpload = (completed: CompleteUploadDto): ReadyUpload => ({
  uploadId: completed.id,
  url: completed.url,
  name: completed.name,
  mediaType: completed.mediaType,
  sizeBytes: completed.sizeBytes,
  isTruncated: completed.isTruncated,
});

type StartedUpload = Awaited<ReturnType<typeof api.uploads.start>>;

/**
 * Sends the bytes with the request the server built, unchanged: its method,
 * its URL and exactly its headers, no credentials. It never retries: the store
 * refuses a second write to the same pathname. Whatever the store answers is
 * only reported; `complete` decides.
 */
const sendBytes = async (
  file: File,
  request: StartedUpload["upload"],
  signal: AbortSignal | undefined
): Promise<PutOutcome> => {
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: file,
      credentials: "omit",
      signal,
    });

    return { kind: "sent", status: response.status };
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    return { kind: "network_error" };
  }
};

/**
 * Uploads one file: `POST /uploads`, the bytes to the store, then
 * `POST /uploads/{id}/complete`.
 *
 * - `complete` is called after any answer of the store (a lost answer may
 *   still have written the file), and its answer decides.
 * - A 409 `upload_not_found` after a PUT that did not succeed is a failed
 *   upload, with the PUT's outcome kept in the result.
 * - An abort cancels the PUT and skips `complete`.
 */
export const uploadFile = async (
  file: File,
  { purpose, signal }: UploadFileOptions
): Promise<UploadResult> => {
  let started: StartedUpload;
  try {
    started = await api.uploads.start(
      {
        purpose,
        filename: file.name,
        sizeBytes: file.size,
        mediaType: file.type || undefined,
      },
      { signal }
    );
  } catch (error) {
    return isAbortError(error)
      ? { status: "aborted" }
      : { status: "failed", error, put: null };
  }

  let put: PutOutcome;
  try {
    put = await sendBytes(file, started.upload, signal);
  } catch {
    return { status: "aborted" };
  }

  try {
    const completed = await api.uploads.complete(
      { uploadId: started.id },
      { signal }
    );

    return { status: "ready", file: toReadyUpload(completed) };
  } catch (error) {
    if (isAbortError(error)) {
      return { status: "aborted" };
    }
    // A 409 `upload_not_found` after a PUT that did not succeed is the PUT's
    // failure: `put` keeps its outcome for the log.
    return { status: "failed", error, put };
  }
};

type BatchOptions = UploadFileOptions & {
  /** Called as soon as one file settles, in the order they finish. */
  onSettled?: (file: File, result: UploadResult) => void;
};

/**
 * Runs `worker` over `items` with at most `limit` in flight and resolves to
 * the results in the order of `items`.
 */
export const mapWithConcurrency = async <TItem, TResult>(
  items: readonly TItem[],
  limit: number,
  worker: (item: TItem) => Promise<TResult>
): Promise<TResult[]> => {
  const results: TResult[] = new Array(items.length);
  let nextIndex = 0;

  const runLane = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index]);
    }
  };

  const laneCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: laneCount }, runLane));

  return results;
};

/**
 * Uploads several files, `UPLOAD_CONCURRENCY` at a time: an account may have
 * 20 unfinished uploads at most, and `POST /uploads` answers 429
 * `too_many_pending` beyond that. After an abort the files that have not
 * started come back as `aborted`.
 */
export const uploadFiles = (
  files: readonly File[],
  { onSettled, ...options }: BatchOptions
): Promise<UploadResult[]> =>
  mapWithConcurrency(files, UPLOAD_CONCURRENCY, async (file) => {
    const result: UploadResult = options.signal?.aborted
      ? { status: "aborted" }
      : await uploadFile(file, options);
    onSettled?.(file, result);

    return result;
  });
