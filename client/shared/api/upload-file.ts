import {
  getApiErrorCode,
  getApiErrorReason,
  isAbortError,
  isApiError,
} from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type { ApiOutputs } from "@/client/shared/api/types";
import { clientLog } from "@/lib/client-logger";

type CompleteUploadDto = ApiOutputs["uploads"]["complete"];

/** What an upload is for; the server applies the purpose's size and type rules. */
export type UploadPurpose = "chat_attachment" | "project_file";

/** How many files of one batch are in flight at once. */
export const UPLOAD_CONCURRENCY = 3;

/** What the store answered to the file's bytes. */
export type PutOutcome =
  | { kind: "sent"; status: number }
  | { kind: "network_error" }
  | { kind: "timeout" };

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

/** Waits `delayMs`; resolves early when the signal aborts. */
export type Sleep = (delayMs: number, signal?: AbortSignal) => Promise<void>;

export type UploadTiming = {
  /** Waits before the 2nd, 3rd... attempt of `complete`; its length bounds the retries. */
  completeRetryDelaysMs: readonly number[];
  /** The PUT is cut after this long (the signed token lives 15 minutes). */
  putTimeoutMs: number;
  sleep: Sleep;
};

export type UploadFileOptions = {
  purpose: UploadPurpose;
  signal?: AbortSignal;
  /** For tests: the delays and the timeout. */
  timing?: Partial<UploadTiming>;
};

const sleepWithSignal: Sleep = (delayMs, signal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const finish = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, delayMs);
    signal?.addEventListener("abort", finish, { once: true });
  });

const DEFAULT_TIMING: UploadTiming = {
  completeRetryDelaysMs: [500, 1500],
  putTimeoutMs: 10 * 60 * 1000,
  sleep: sleepWithSignal,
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

const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error && error.name === "TimeoutError";

const isPutSuccessful = (put: PutOutcome): boolean =>
  put.kind === "sent" && put.status >= 200 && put.status < 300;

/**
 * Sends the bytes with the request the server built: its method, its URL and
 * exactly its headers, no credentials, no redirects. The body is an untyped
 * `Blob`, so the browser adds no `Content-Type` of its own (the store reads
 * `x-content-type`). It never retries: the store refuses a second write to the
 * same pathname. It is cut after `putTimeoutMs`. Whatever the store answers is
 * only reported; `complete` decides. Only an abort by the caller is thrown.
 */
const sendBytes = async (
  file: File,
  request: StartedUpload["upload"],
  signal: AbortSignal | undefined,
  putTimeoutMs: number
): Promise<PutOutcome> => {
  const timeoutSignal = AbortSignal.timeout(putTimeoutMs);
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: new Blob([file]),
      credentials: "omit",
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal,
    });

    return { kind: "sent", status: response.status };
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }

    return isTimeoutError(error) || timeoutSignal.aborted
      ? { kind: "timeout" }
      : { kind: "network_error" };
  }
};

/**
 * Whether a failed `complete` may be asked again: it is idempotent. A store
 * failure (502), a lost request, and a 409 `upload_not_found` after a PUT that
 * answered 2xx (the file may not be visible yet) are transient; a refusal
 * (4xx) and a 409 after a failed PUT are final.
 */
const isCompleteRetryable = (error: unknown, put: PutOutcome): boolean => {
  if (!isApiError(error)) {
    return true;
  }
  const code = getApiErrorCode(error);
  if (code === "UPSTREAM_ERROR") {
    return true;
  }

  return (
    code === "CONFLICT" &&
    getApiErrorReason(error) === "upload_not_found" &&
    isPutSuccessful(put)
  );
};

type CompleteOutcome =
  | { kind: "done"; completed: CompleteUploadDto }
  | { kind: "aborted" }
  | { kind: "failed"; error: unknown };

const completeWithRetries = async (
  uploadId: string,
  put: PutOutcome,
  signal: AbortSignal | undefined,
  { completeRetryDelaysMs, sleep }: UploadTiming
): Promise<CompleteOutcome> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const completed = await api.uploads.complete({ uploadId }, { signal });

      return { kind: "done", completed };
    } catch (error) {
      if (isAbortError(error) || signal?.aborted) {
        return { kind: "aborted" };
      }
      const delayMs = completeRetryDelaysMs[attempt];
      if (delayMs === undefined || !isCompleteRetryable(error, put)) {
        return { kind: "failed", error };
      }
      await sleep(delayMs, signal);
      if (signal?.aborted) {
        return { kind: "aborted" };
      }
    }
  }
};

/** `same_origin` when the bytes went to this site, else the store itself. */
const getPutTarget = (requestUrl: string): "same_origin" | "store" => {
  if (typeof window === "undefined") {
    return "store";
  }

  try {
    return new URL(requestUrl).origin === window.location.origin
      ? "same_origin"
      : "store";
  } catch {
    return "store";
  }
};

/**
 * One log entry for an upload whose bytes did not reach the store (a blocked
 * host, a timeout, an HTTP error): the purpose, what the store answered, the
 * API code, the size, the type and `target`: whether the bytes went to this
 * site (the upload front behind our proxy) or to the store's own host. Never
 * the name, a URL or a token.
 */
const logFailedPut = (
  file: File,
  purpose: UploadPurpose,
  {
    put,
    error,
    requestUrl,
  }: { put: PutOutcome; error: unknown; requestUrl: string }
): void => {
  clientLog.error("Upload failed: the store did not take the file", {
    purpose,
    target: getPutTarget(requestUrl),
    put: put.kind === "sent" ? { kind: put.kind, status: put.status } : put,
    errorCode: getApiErrorCode(error),
    sizeBytes: file.size,
    mediaType: file.type || null,
  });
};

/**
 * Uploads one file: `POST /uploads`, the bytes to the store, then
 * `POST /uploads/{id}/complete`.
 *
 * - `complete` is called after any answer of the store (a lost answer may
 *   still have written the file), and its answer decides. It is tried up to
 *   three times for transient failures; the PUT is never repeated.
 * - A 409 `upload_not_found` after a PUT that did not succeed is a failed
 *   upload, with the PUT's outcome kept in the result and logged once.
 * - An abort cancels the PUT, stops the retries and skips `complete`.
 */
export const uploadFile = async (
  file: File,
  { purpose, signal, timing }: UploadFileOptions
): Promise<UploadResult> => {
  const resolvedTiming = { ...DEFAULT_TIMING, ...timing };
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
    put = await sendBytes(
      file,
      started.upload,
      signal,
      resolvedTiming.putTimeoutMs
    );
  } catch {
    return { status: "aborted" };
  }

  const outcome = await completeWithRetries(
    started.id,
    put,
    signal,
    resolvedTiming
  );
  if (outcome.kind === "done") {
    return { status: "ready", file: toReadyUpload(outcome.completed) };
  }
  if (outcome.kind === "aborted") {
    return { status: "aborted" };
  }
  if (!isPutSuccessful(put)) {
    logFailedPut(file, purpose, {
      put,
      error: outcome.error,
      requestUrl: started.upload.url,
    });
  }

  return { status: "failed", error: outcome.error, put };
};

type BatchOptions = UploadFileOptions & {
  /**
   * Turns a picked file into the one to send (e.g. converts a picture). It must
   * not reject; if it does, that file ends as `failed` so no lane hangs.
   */
  prepareFile?: (file: File) => Promise<File>;
  /**
   * Called as soon as one file settles, in the order they finish. `file` is the
   * picked one, `sentFile` is what was uploaded.
   */
  onSettled?: (file: File, result: UploadResult, sentFile: File) => void;
};

type SettledUpload = { result: UploadResult; sentFile: File };

const prepareAndUpload = async (
  file: File,
  {
    prepareFile,
    ...options
  }: Pick<BatchOptions, "prepareFile"> & UploadFileOptions
): Promise<SettledUpload> => {
  let sentFile = file;
  if (prepareFile && !options.signal?.aborted) {
    try {
      sentFile = await prepareFile(file);
    } catch (error) {
      return { result: { status: "failed", error, put: null }, sentFile };
    }
  }
  if (options.signal?.aborted) {
    return { result: { status: "aborted" }, sentFile };
  }

  return { result: await uploadFile(sentFile, options), sentFile };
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
 * 20 uploads waiting for their bytes at most, and `POST /uploads` answers 429
 * `too_many_pending` beyond that. After an abort the files that have not
 * started come back as `aborted`.
 */
export const uploadFiles = (
  files: readonly File[],
  { onSettled, ...options }: BatchOptions
): Promise<UploadResult[]> =>
  mapWithConcurrency(files, UPLOAD_CONCURRENCY, async (file) => {
    const { result, sentFile } = await prepareAndUpload(file, options);
    onSettled?.(file, result, sentFile);

    return result;
  });
