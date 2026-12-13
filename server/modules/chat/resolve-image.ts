import { createHash } from "node:crypto";

import {
  AttachmentFetchError,
  fetchAttachmentBytes,
} from "@/server/modules/uploads/attachment-fetch-policy";
import { createSemaphore, SemaphoreFullError } from "./concurrency";
import {
  classifySource,
  encodeFitted,
  fitTargetLongSide,
  type ImageFacts,
  type ImageInputLimits,
  readImageFacts,
} from "./fit-image-bytes";
import {
  type FitOutput,
  type FitVerdict,
  outputCache,
  type SourceEntry,
  shareWork,
  sourceCache,
} from "./image-fit-cache";
import { logFitted, logNote } from "./image-fit-logs";

/**
 * Sharp runs on the libuv pool (4 threads) that DNS, fs and crypto of every
 * other request need too, so all turns of the process share two decode and
 * encode jobs. Each waiting job holds up to 10 MiB of downloaded bytes, so the
 * queue is short; a job that finds it full is skipped and keeps its URL.
 */
const MAX_PARALLEL_SHARP_JOBS = 2;

export const MAX_QUEUED_SHARP_JOBS = 16;

const SHA_PREFIX_LENGTH = 12;

const sharpJobs = createSemaphore(
  MAX_PARALLEL_SHARP_JOBS,
  MAX_QUEUED_SHARP_JOBS
);

export type ImageContext = {
  modelId: string;
  chatId: string;
  limits: ImageInputLimits;
  /** The turn's own signal: a stop cancels the downloads. */
  abortSignal?: AbortSignal;
};

/** `busy`: the queue was full. `failed`: not decided, may work next time. */
export type ResolvedImage =
  | { kind: "verdict"; verdict: FitVerdict }
  | { kind: "busy" }
  | { kind: "failed" };

type Decision =
  | { kind: "done"; verdict: FitVerdict }
  | { kind: "needs_fit"; facts: ImageFacts };

const outputKeyOf = (
  url: URL,
  facts: ImageFacts,
  limits: ImageInputLimits
): string =>
  `${fitTargetLongSide(facts, limits)}|${limits.maxBytes}|${url.href}`;

/** Decides from what is known: the source entry and, when needed, the output. */
const decideEntry = (
  url: URL,
  entry: SourceEntry,
  limits: ImageInputLimits
): Decision => {
  if (entry.kind === "passthrough") {
    return { kind: "done", verdict: { kind: "fits" } };
  }
  if (entry.kind === "undecodable") {
    return { kind: "done", verdict: { kind: "note", reason: "undecodable" } };
  }
  const decision = classifySource(entry.facts, limits);
  if (decision === "fits") {
    return { kind: "done", verdict: { kind: "fits" } };
  }
  if (decision !== "needs_fit") {
    return { kind: "done", verdict: { kind: "note", reason: decision } };
  }
  const output = outputCache.get(outputKeyOf(url, entry.facts, limits));
  return output
    ? { kind: "done", verdict: output }
    : { kind: "needs_fit", facts: entry.facts };
};

const failureReason = (error: unknown): string => {
  if (error instanceof AttachmentFetchError) {
    return error.reason;
  }
  if (error instanceof Error) {
    return error.name === "AbortError" || error.name === "TimeoutError"
      ? "aborted"
      : error.name;
  }
  return "unknown";
};

const readEntry = async (bytes: Uint8Array): Promise<SourceEntry> => {
  try {
    return { kind: "facts", facts: await readImageFacts(bytes) };
  } catch {
    return { kind: "undecodable" };
  }
};

const fitAndCache = async (
  url: URL,
  bytes: Uint8Array,
  facts: ImageFacts,
  context: ImageContext
): Promise<FitOutput> => {
  const { limits } = context;
  const startedAt = Date.now();
  let output: FitOutput;
  try {
    const result = await sharpJobs.run(() =>
      encodeFitted(bytes, facts, limits)
    );
    output =
      result.kind === "fitted"
        ? {
            ...result,
            sourceBytes: bytes.byteLength,
            sha: createHash("sha256")
              .update(result.bytes)
              .digest("hex")
              .slice(0, SHA_PREFIX_LENGTH),
          }
        : { kind: "note", reason: "unfittable" };
  } catch (error) {
    if (error instanceof SemaphoreFullError) {
      throw error;
    }
    output = { kind: "note", reason: "undecodable" };
  }
  outputCache.set(outputKeyOf(url, facts, limits), output);
  if (output.kind === "fitted") {
    logFitted(output, context, Date.now() - startedAt);
  } else {
    logNote(context, output.reason, facts, bytes.byteLength);
  }
  return output;
};

const download = (url: URL, abortSignal?: AbortSignal): Promise<Uint8Array> => {
  if (abortSignal?.aborted) {
    throw new DOMException("The turn was stopped", "AbortError");
  }
  return fetchAttachmentBytes(url.href, { signal: abortSignal });
};

const compute = async (
  url: URL,
  context: ImageContext
): Promise<ResolvedImage> => {
  const { chatId, modelId, limits, abortSignal } = context;
  let bytes: Uint8Array | null = null;
  try {
    let entry = sourceCache.get(url.href);
    if (!entry) {
      if (sharpJobs.isFull()) {
        return { kind: "busy" };
      }
      bytes = await download(url, abortSignal);
      entry = await readEntry(bytes);
      sourceCache.set(url.href, entry);
      const first = decideEntry(url, entry, limits);
      if (first.kind === "done" && first.verdict.kind === "note") {
        const facts = entry.kind === "facts" ? entry.facts : null;
        logNote(context, first.verdict.reason, facts, bytes.byteLength);
      }
    }
    const decision = decideEntry(url, entry, limits);
    if (decision.kind === "done") {
      return { kind: "verdict", verdict: decision.verdict };
    }
    bytes ??= await download(url, abortSignal);
    const output = await fitAndCache(url, bytes, decision.facts, context);
    return { kind: "verdict", verdict: output };
  } catch (error) {
    if (error instanceof SemaphoreFullError) {
      return { kind: "busy" };
    }
    if (
      error instanceof AttachmentFetchError &&
      error.reason === "url_not_allowed"
    ) {
      // Policy, not a transient failure: keep the URL and stop asking.
      sourceCache.set(url.href, { kind: "passthrough" });
    }
    console.warn("[chat-images] could not check an image", {
      chatId,
      model: modelId,
      reason: failureReason(error),
    });
    return error instanceof AttachmentFetchError &&
      error.reason === "url_not_allowed"
      ? { kind: "verdict", verdict: { kind: "fits" } }
      : { kind: "failed" };
  }
};

/**
 * Decides one image for the limits of the call; never rejects. Facts and
 * outputs come from the caches without a download; work that is needed is
 * shared with every other turn of the process that asks for the same image.
 */
export const resolveImage = async (
  url: URL,
  context: ImageContext
): Promise<ResolvedImage> => {
  const known = sourceCache.get(url.href);
  if (known) {
    const decision = decideEntry(url, known, context.limits);
    if (decision.kind === "done") {
      return { kind: "verdict", verdict: decision.verdict };
    }
  }
  const { maxSidePx, maxBytes } = context.limits;
  return await shareWork(`${maxSidePx}x${maxBytes}|${url.href}`, () =>
    compute(url, context)
  );
};
