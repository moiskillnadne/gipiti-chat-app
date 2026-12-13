import type { ModelMessage } from "ai";

import { isAnthropicModel } from "@/lib/ai/models";

import { mapWithLimit } from "./concurrency";
import {
  ANTHROPIC_IMAGE_LIMITS,
  ANTHROPIC_MANY_IMAGES_LIMITS,
  type ImageInputLimits,
} from "./fit-image-bytes";
import type { FitVerdict } from "./image-fit-cache";
import {
  applyVerdicts,
  countImageBlocks,
  fileParts,
  toImageUrl,
} from "./image-parts";
import { type ImageContext, resolveImage } from "./resolve-image";

/** The whole step, all images together, may delay the turn this long. */
export const IMAGE_FIT_BUDGET_MS = 10_000;

/** Above this many images and PDFs in one request Anthropic limits each image further. */
export const MANY_IMAGES_THRESHOLD = 20;

const MAX_PARALLEL_DOWNLOADS = 4;

type FitOptions = {
  modelId: string;
  chatId: string;
  /** The turn's own signal: a stop cancels the downloads. */
  abortSignal?: AbortSignal;
  /** Overrides `IMAGE_FIT_BUDGET_MS`; for tests. */
  budgetMs?: number;
};

/**
 * The limits of the images a model accepts, or null for a model that has no
 * known limit (its images are sent untouched).
 */
export const getImageInputLimits = (
  modelId: string
): ImageInputLimits | null =>
  isAnthropicModel(modelId) ? ANTHROPIC_IMAGE_LIMITS : null;

/** Resolves when `signal` aborts, at once if it already has. */
const signalAborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

const uniqueImageUrls = (messages: ModelMessage[]): URL[] => [
  ...new Map(
    fileParts(messages)
      .map(toImageUrl)
      .filter((url): url is URL => url !== null)
      .map((url) => [url.href, url])
  ).values(),
];

/**
 * Shrinks the images of an Anthropic turn to what its routes accept.
 *
 * A chat sends every image of its history on every turn, and Anthropic's
 * routes refuse a side over 8000 px (3000 px above 20 images and PDFs in one
 * request) or a body over their size cap, so one oversized upload would make
 * the chat fail for good. An image that does not fit is re-encoded and sent
 * inline for this request only; one that cannot be fitted becomes a text note.
 * The stored message and its URL are untouched. Other models are not touched
 * and download nothing.
 *
 * It never throws and never waits longer than the budget: an image that is not
 * decided in time keeps its URL, and its work goes on in the background to
 * fill the cache for the next turn.
 */
export const fitImagesForModel = async (
  messages: ModelMessage[],
  options: FitOptions
): Promise<ModelMessage[]> => {
  const {
    modelId,
    chatId,
    abortSignal,
    budgetMs = IMAGE_FIT_BUDGET_MS,
  } = options;
  try {
    if (!getImageInputLimits(modelId)) {
      return messages;
    }
    const urls = uniqueImageUrls(messages);
    if (urls.length === 0) {
      return messages;
    }
    const limits =
      countImageBlocks(messages) > MANY_IMAGES_THRESHOLD
        ? ANTHROPIC_MANY_IMAGES_LIMITS
        : ANTHROPIC_IMAGE_LIMITS;
    const context: ImageContext = { modelId, chatId, limits, abortSignal };
    const verdicts = new Map<string, FitVerdict>();
    let skippedCount = 0;
    const budgetSignal = AbortSignal.timeout(budgetMs);
    const waitSignal = abortSignal
      ? AbortSignal.any([abortSignal, budgetSignal])
      : budgetSignal;

    const allWork = mapWithLimit(urls, MAX_PARALLEL_DOWNLOADS, async (url) => {
      const resolved = await resolveImage(url, context);
      if (resolved.kind === "verdict") {
        verdicts.set(url.href, resolved.verdict);
      } else if (resolved.kind === "busy") {
        skippedCount += 1;
      }
    }).catch((error: unknown) => {
      console.error("[chat-images] fitting images failed", {
        chatId,
        model: modelId,
        reason: error instanceof Error ? error.name : "unknown",
      });
    });
    await Promise.race([allWork, signalAborted(waitSignal)]);

    if (skippedCount > 0) {
      console.warn("[chat-images] fitting is busy", {
        chatId,
        model: modelId,
        skipped: skippedCount,
      });
    }
    const pending = urls.length - verdicts.size - skippedCount;
    if (waitSignal.aborted && pending > 0) {
      console.warn("[chat-images] fitting ran out of time", {
        chatId,
        model: modelId,
        pending,
      });
    }
    return applyVerdicts(messages, new Map(verdicts));
  } catch (error) {
    console.error("[chat-images] fitting images failed", {
      chatId,
      model: modelId,
      reason: error instanceof Error ? error.name : "unknown",
    });
    return messages;
  }
};
