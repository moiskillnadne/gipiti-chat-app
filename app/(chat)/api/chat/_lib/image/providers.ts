import { gateway } from "@ai-sdk/gateway";
import { APICallError, type SharedV2ProviderOptions } from "@ai-sdk/provider";
import {
  convertToModelMessages,
  type ModelMessage,
  generateImage as sdkGenerateImage,
  streamText,
} from "ai";
import { selectImageModeSources } from "@/lib/ai/chat-images";
import { buildImageUrlPart } from "@/lib/ai/image-file-part";
import { generateImageGenerationId } from "@/lib/ai/media-upload";
import {
  getDedicatedImageGatewayModelId,
  getMaxSourceImages,
  getModelById,
  getOpenAIImageGatewayModelId,
  isDedicatedImageModel,
  isOpenAIImageModel,
} from "@/lib/ai/models";
import { myProvider } from "@/lib/ai/providers";
import {
  generateRecraftImage,
  isRecraftModel,
  RECRAFT_PRO_GATEWAY_MODEL_ID,
} from "@/lib/ai/recraft-client";
import { CHAT_TURN_MAX_RETRIES } from "@/lib/ai/sdk-retries";
import { getDocumentByGenerationId } from "@/lib/db/query/document/get-document-by-generation-id";
import { ChatSDKError } from "@/lib/errors";
import { getTranslations } from "@/lib/i18n/translate";
import type { ChatMessage } from "@/lib/types";
import { sanitizeFilePartsForModel } from "@/server/modules/chat/drop-unparsable-file-parts";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";
import { resolveFixedImageSize } from "./fixed-image-sizes";
import {
  ImageGenerationError,
  type ImageGenResult,
  type ImageProvider,
} from "./types";

const DEFAULT_IMAGE_MEDIA_TYPE = "image/png";

/** Cap on the model-text snippet kept for logging / the error card. */
const TEXT_PREVIEW_MAX_LENGTH = 300;

/**
 * Without this, multimodal image models decide for themselves whether a prompt
 * is an image task: stronger Gemini tiers (Pro / Flash) answer prompts like
 * "создай карточку товара" with copywriting text and no image, which the user
 * sees as a failed generation. Forcing the image modality via
 * `responseModalities: ["IMAGE"]` returns an empty response instead, so a
 * system instruction is the only lever that reliably works.
 */
const MULTIMODAL_IMAGE_SYSTEM_PROMPT =
  "You are an image generation model. Every user message is a request to " +
  "generate or edit an image. Always produce an image in your response — " +
  "never answer with text only. If the request describes a design, card, " +
  "document, banner, or layout, render it as an image.";

/** The edit endpoint requires a concrete size; "auto" is not accepted. */
const OPENAI_EDIT_DEFAULT_SIZE = "1024x1024";

// Card-safe texts for provider request rejections (app locale is ru-only).
const INVALID_ARGUMENT_USER_MESSAGE =
  "Модель отклонила параметры запроса. Попробуйте другие настройки " +
  "изображения или другую модель.";
const SOURCE_IMAGE_FETCH_USER_MESSAGE =
  "Не удалось загрузить исходное изображение для редактирования. " +
  "Прикрепите изображение заново и повторите попытку.";

/**
 * Provider 400s are permanent request rejections (an option the model no
 * longer accepts, or Vertex failing to fetch the edit-base URL) — retrying the
 * same request can never succeed, so the card must say what went wrong instead
 * of showing the blank generic failure users respond to by retrying.
 */
const toImageGenerationError = (
  streamError: unknown,
  modelId: string
): Error => {
  const { statusCode, message } = streamError as {
    statusCode?: unknown;
    message?: unknown;
  };
  const errorMessage =
    typeof message === "string" ? message : JSON.stringify(streamError);

  if (statusCode === 400) {
    const userMessage = errorMessage.includes(
      "fetch content from the provided URL"
    )
      ? SOURCE_IMAGE_FETCH_USER_MESSAGE
      : INVALID_ARGUMENT_USER_MESSAGE;
    return new ImageGenerationError(
      `Image generation rejected (model ${modelId}): ${errorMessage}`,
      userMessage
    );
  }

  return streamError instanceof Error
    ? streamError
    : new Error(`Image generation failed: ${errorMessage}`);
};

/** The pictures of the chat this model works from (see `chat-images.ts`). */
const selectSourceUrls = (
  modelId: string,
  uiMessages: ChatMessage[]
): string[] => selectImageModeSources(uiMessages, getMaxSourceImages(modelId));

/**
 * Download the source images one after another, to hold one download at a time.
 * A URL can be a file part the client sent, so it goes through the attachment
 * fetch policy (the app's Blob store only, size cap, timeout); generated images
 * live in the same store.
 */
async function fetchSourceImages(
  urls: string[],
  abortSignal: AbortSignal
): Promise<Uint8Array[]> {
  const images: Uint8Array[] = [];
  try {
    for (const url of urls) {
      images.push(await fetchAttachmentBytes(url, { signal: abortSignal }));
    }
  } catch (error) {
    // A stop is not a failed download: the handler shows it as stopped.
    if (abortSignal.aborted) {
      throw error;
    }
    console.error("Source image download failed:", error);
    throw new ImageGenerationError(
      "Source image download failed",
      SOURCE_IMAGE_FETCH_USER_MESSAGE
    );
  }
  return images;
}

/** Logs why an edit failed and builds the error whose text the card shows. */
const toImageEditError = async (
  error: unknown,
  modelId: string
): Promise<ImageGenerationError> => {
  console.error("Image edit failed:", { modelId, error });
  const t = await getTranslations("chat.media");
  return new ImageGenerationError(
    `Image edit failed (model ${modelId})`,
    t("imageEditFailed")
  );
};

/** Prompt accepted by `generateImage`: plain text, or image(s) + instruction. */
type ImageEditPrompt = string | { images: Uint8Array[]; text: string };

type ImageEditInput = {
  modelId: string;
  text: string;
  sourceUrls: string[];
  abortSignal: AbortSignal;
};

/**
 * Run an image generation: an edit of the source pictures, or text-to-image
 * without them. A failed edit is an error for the user, never a picture drawn
 * from the text alone: it would show strangers and be charged for.
 */
async function runImageEdit<TResult>(
  { modelId, text, sourceUrls, abortSignal }: ImageEditInput,
  run: (prompt: ImageEditPrompt) => Promise<TResult>
): Promise<TResult> {
  if (sourceUrls.length === 0) {
    return run(text);
  }

  const images = await fetchSourceImages(sourceUrls, abortSignal);

  try {
    return await run({ images, text });
  } catch (error) {
    // A stop is not a failed edit: the handler shows it as stopped.
    if (abortSignal.aborted) {
      throw error;
    }
    throw await toImageEditError(error, modelId);
  }
}

async function resolvePreviousImageUrl(
  previousGenerationId: string | undefined
): Promise<string | undefined> {
  if (!previousGenerationId) {
    return;
  }
  try {
    const previousDoc = await getDocumentByGenerationId({
      generationId: previousGenerationId,
    });
    if (previousDoc?.content) {
      return previousDoc.content;
    }
    console.warn("Previous document not found, generating new image");
  } catch (error) {
    console.error("Error fetching previous document:", error);
  }
  return;
}

/**
 * OpenAI gpt-image models (GPT Image 2, 2.5 Flare, 2.5 Sunburst) via
 * gateway.imageModel(). Supports text-to-image and edit mode (input image
 * forwarded through generateImage's prompt object). Cost is read from the
 * gateway provider metadata, unlike the prior direct-SDK path which could not
 * report image usage.
 */
const openaiImageProvider: ImageProvider = async ({
  modelId,
  prompt,
  settings,
  previousGenerationId,
  uiMessages,
  abortSignal,
  onReasoning,
}): Promise<ImageGenResult> => {
  // The pictures of the conversation come first, so "edit this" targets what
  // the user is looking at; the generation-id chain only when it has none.
  let sourceUrls = selectSourceUrls(modelId, uiMessages);
  if (sourceUrls.length === 0) {
    const previousImageUrl =
      await resolvePreviousImageUrl(previousGenerationId);
    sourceUrls = previousImageUrl ? [previousImageUrl] : [];
  }
  const isEdit = sourceUrls.length > 0;
  onReasoning(
    isEdit ? "Editing image with OpenAI..." : "Generating image with OpenAI..."
  );

  // For OpenAI the aspectRatio setting holds a concrete size string
  // ("1024x1024" | "1536x1024" | "1024x1536") or "auto". Map it to `size`;
  // the edit path requires a concrete size, so fall back to the square default.
  const requestedSize =
    settings?.aspectRatio && settings.aspectRatio !== "auto"
      ? settings.aspectRatio
      : undefined;
  const size = isEdit
    ? (requestedSize ?? OPENAI_EDIT_DEFAULT_SIZE)
    : requestedSize;

  // Quality is a provider-specific option ("auto" | "low" | "medium" | "high").
  const providerOptions: SharedV2ProviderOptions | undefined = settings?.quality
    ? { openai: { quality: settings.quality } }
    : undefined;

  try {
    const result = await runImageEdit(
      { modelId, text: prompt, sourceUrls, abortSignal },
      (imagePrompt) =>
        sdkGenerateImage({
          model: gateway.imageModel(getOpenAIImageGatewayModelId(modelId)),
          prompt: imagePrompt,
          abortSignal,
          maxRetries: CHAT_TURN_MAX_RETRIES,
          ...(size && { size: size as `${number}x${number}` }),
          ...(providerOptions && { providerOptions }),
        })
    );

    const gatewayCost = (
      result.providerMetadata?.gateway as Record<string, unknown> | undefined
    )?.cost;

    return {
      base64: result.image?.base64,
      mediaType: result.image?.mediaType ?? DEFAULT_IMAGE_MEDIA_TYPE,
      usageMetadata: {
        promptTokenCount: result.usage.inputTokens ?? 0,
        candidatesTokenCount: result.usage.outputTokens ?? 0,
        thoughtsTokenCount: 0,
        totalTokenCount: result.usage.totalTokens ?? 0,
      },
      costUsd: gatewayCost == null ? 0 : Number.parseFloat(String(gatewayCost)),
      responseId: generateImageGenerationId(),
    };
  } catch (error) {
    if (APICallError.isInstance(error)) {
      console.error("OpenAI image generation error:", error);
      if (error.statusCode === 400) {
        throw new ChatSDKError("bad_request:api");
      }
      if (error.statusCode === 429) {
        throw new ChatSDKError("rate_limit:chat");
      }
    }
    throw error;
  }
};

/**
 * Recraft V4 Pro via gateway.imageModel (no style support on V4). Text-to-image
 * only: through the gateway it rejects every image input with a 400.
 */
const recraftImageProvider: ImageProvider = async ({
  prompt,
  settings,
  abortSignal,
  onReasoning,
}): Promise<ImageGenResult> => {
  onReasoning("Generating image with Recraft...");

  const size = resolveFixedImageSize(
    RECRAFT_PRO_GATEWAY_MODEL_ID,
    settings?.aspectRatio
  );

  const recraft = await generateRecraftImage(prompt, { size, abortSignal });

  return {
    base64: recraft.base64,
    mediaType: recraft.mediaType,
    usageMetadata: {
      promptTokenCount: recraft.usage.inputTokens ?? 0,
      candidatesTokenCount: recraft.usage.outputTokens ?? 0,
      thoughtsTokenCount: 0,
      totalTokenCount: recraft.usage.totalTokens ?? 0,
    },
    costUsd: recraft.totalCostUsd ? Number.parseFloat(recraft.totalCostUsd) : 0,
    responseId: generateImageGenerationId(),
  };
};

/**
 * ByteDance rejects `aspectRatio` and shapes output through `size` instead — an
 * aspect ratio sent to Seedream is silently dropped and every render comes back
 * square (probed 2026-08-22 across 4.5, 5.0 Lite and 5.0 Pro), which made the
 * composer's ratio picker a placebo on those models.
 *
 * Each ratio `BYTEDANCE_IMAGE_GEN_CONFIG` offers is mapped to exact dimensions
 * that clear Seedream's floor of 3 686 400 pixels ("image size must be at least
 * 3686400 pixels" — a 400 below it) while keeping the ratio exact and both
 * sides multiples of 16. The square default and the widest ratio were verified
 * against 5.0 Lite, the strictest of the three.
 */
const BYTEDANCE_ASPECT_TO_SIZE: Record<string, `${number}x${number}`> = {
  "1:1": "1920x1920",
  "4:3": "2240x1680",
  "3:4": "1680x2240",
  "16:9": "2560x1440",
  "9:16": "1440x2560",
  "3:2": "2352x1568",
  "2:3": "1568x2352",
  "21:9": "3024x1296",
};

/**
 * The shape parameter a dedicated model actually honours. Everything except
 * ByteDance and the fixed-size models (FLUX 3.1 Image, MiniMax H3 Image, Muse
 * Image 2.0; the table in fixed-image-sizes.ts also holds Recraft V4.1 Pro, which has its own
 * provider, `recraftImageProvider`) takes `aspectRatio`; sending it to
 * Seedream is silently ignored, so those models get the equivalent `size`
 * instead.
 */
const buildImageShapeParams = (
  gatewayModelId: string,
  aspectRatio: string | undefined
):
  | { aspectRatio: `${number}:${number}` }
  | { size: `${number}x${number}` }
  | undefined => {
  // Billed by pixels or without `aspectRatio` support: always an exact size,
  // on generation and on edits, even when the ratio is missing or unknown
  // (see fixed-image-sizes.ts).
  const fixedSize = resolveFixedImageSize(gatewayModelId, aspectRatio);
  if (fixedSize) {
    return { size: fixedSize };
  }

  if (!aspectRatio) {
    return;
  }

  if (gatewayModelId.startsWith("bytedance/")) {
    const size = BYTEDANCE_ASPECT_TO_SIZE[aspectRatio];
    return size ? { size } : undefined;
  }

  return { aspectRatio: aspectRatio as `${number}:${number}` };
};

/**
 * ByteDance stamps a visible "AI generated" mark bottom-right unless told not
 * to (probed 2026-11-20 on Seedream 5.0 Pro and 5.5; with the option all four
 * Seedream ids returned clean images and no warning).
 */
const buildImageProviderOptions = (
  gatewayModelId: string
): SharedV2ProviderOptions | undefined => {
  if (gatewayModelId.startsWith("bytedance/")) {
    return { bytedance: { watermark: false } };
  }
  // MiniMax H3 returns a 5-6 MB JPEG by default; WebP is honoured (probed
  // 2026-12-11) and the upload takes the media type the SDK reports. The
  // option is camelCase: `output_format` is silently ignored.
  if (gatewayModelId.startsWith("minimax/")) {
    return { minimax: { outputFormat: "webp" } };
  }
  return;
};

/**
 * Dedicated gateway image models (grok-imagine-image, flux-2-max,
 * flux-kontext-max, seedream). Edits the chat's pictures when there are any,
 * else text-to-image. A model without image input takes none (its limit is 0).
 */
const dedicatedImageProvider: ImageProvider = async ({
  modelId,
  prompt,
  settings,
  uiMessages,
  abortSignal,
  onReasoning,
}): Promise<ImageGenResult> => {
  const gatewayModelId = getDedicatedImageGatewayModelId(modelId);
  const sourceUrls = selectSourceUrls(modelId, uiMessages);
  onReasoning(
    sourceUrls.length > 0 ? "Editing image..." : "Generating image..."
  );

  const providerOptions = buildImageProviderOptions(gatewayModelId);
  const shapeParams = buildImageShapeParams(
    gatewayModelId,
    settings?.aspectRatio
  );

  const result = await runImageEdit(
    { modelId, text: prompt, sourceUrls, abortSignal },
    (imagePrompt) =>
      sdkGenerateImage({
        model: gateway.imageModel(gatewayModelId),
        prompt: imagePrompt,
        abortSignal,
        maxRetries: CHAT_TURN_MAX_RETRIES,
        ...shapeParams,
        ...(providerOptions && { providerOptions }),
      })
  );

  const gatewayCost = (
    result.providerMetadata?.gateway as Record<string, unknown> | undefined
  )?.cost;

  return {
    base64: result.image?.base64,
    // Klein returns JPEG and Recraft Flash WebP; the type names the upload.
    mediaType: result.image?.mediaType ?? DEFAULT_IMAGE_MEDIA_TYPE,
    usageMetadata: {
      promptTokenCount: result.usage.inputTokens ?? 0,
      candidatesTokenCount: result.usage.outputTokens ?? 0,
      thoughtsTokenCount: 0,
      totalTokenCount: result.usage.totalTokens ?? 0,
    },
    costUsd: gatewayCost == null ? 0 : Number.parseFloat(String(gatewayCost)),
    responseId: generateImageGenerationId(),
  };
};

/** One `streamText` call of a multimodal image model, read to its end. */
const streamMultimodalImage: ImageProvider = async ({
  modelId,
  prompt,
  settings,
  uiMessages,
  chatId,
  abortSignal,
  onReasoning,
}): Promise<ImageGenResult> => {
  // Gemini ("Nano Banana") only treats an image as an edit base when it rides on
  // the *current user turn*. Left as an assistant part buried in history, it
  // regenerates from scratch. So when the chat already has an image, send a
  // single user turn of [instruction + images] — same shape gpt-image-2 uses,
  // which edits correctly. With no image, fall back to the full conversation.
  const sourceUrls = selectSourceUrls(modelId, uiMessages);
  const messages: ModelMessage[] =
    sourceUrls.length > 0
      ? [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              ...sourceUrls.map(buildImageUrlPart),
            ],
          },
        ]
      : await convertToModelMessages(
          sanitizeFilePartsForModel(uiMessages, chatId ?? "unknown")
        );

  const modelDef = getModelById(modelId);
  let mergedProviderOptions: SharedV2ProviderOptions =
    modelDef?.providerOptions ?? {};

  if (modelDef?.provider === "google" && settings) {
    const googleBase =
      (mergedProviderOptions.google as Record<string, unknown>) ?? {};
    const googleImageConfig =
      (googleBase.imageConfig as Record<string, string>) ?? {};
    mergedProviderOptions = {
      ...mergedProviderOptions,
      google: {
        ...googleBase,
        imageConfig: {
          ...googleImageConfig,
          ...(settings.quality && { imageSize: settings.quality }),
          ...(settings.aspectRatio && { aspectRatio: settings.aspectRatio }),
        },
      },
    };
  }

  const result = streamText({
    model: myProvider.languageModel(modelId),
    instructions: MULTIMODAL_IMAGE_SYSTEM_PROMPT,
    messages,
    providerOptions: mergedProviderOptions,
    abortSignal,
    maxRetries: CHAT_TURN_MAX_RETRIES,
  });

  let base64: string | undefined;
  let mediaType = DEFAULT_IMAGE_MEDIA_TYPE;
  let usageMetadata: ImageGenResult["usageMetadata"];
  let costUsd = 0;
  let responseId: string | undefined;
  let streamError: unknown;
  let finishReason: string | undefined;
  let textPreview = "";
  let hasFinishedStep = false;
  // SDK 7 delivers a file produced inside the model's reasoning as its own part
  // (SDK 6 sent it as `file`). It is used only when no `file` part arrives.
  let reasoningFile: { base64: string; mediaType: string } | undefined;
  const deltaCounts: Record<string, number> = {};

  for await (const delta of result.stream) {
    deltaCounts[delta.type] = (deltaCounts[delta.type] ?? 0) + 1;

    if (delta.type === "reasoning-delta") {
      onReasoning(delta.text);
    }

    if (
      delta.type === "text-delta" &&
      textPreview.length < TEXT_PREVIEW_MAX_LENGTH
    ) {
      textPreview += delta.text;
    }

    // streamText surfaces provider failures (e.g. a 400 for an unsupported
    // image size) as error deltas instead of throwing — without this the
    // stream ends with no file and the caller can't tell success from failure.
    if (delta.type === "error") {
      streamError = delta.error;
    }

    if (delta.type === "file") {
      // `base64` is the public getter; it also works for a file built from bytes.
      const fileBase64 = delta.file.base64;
      if (fileBase64) {
        base64 = fileBase64;
        mediaType = delta.file.mediaType;
      }
    }

    if (delta.type === "reasoning-file") {
      const reasoningFileBase64 = delta.file.base64;
      if (reasoningFileBase64) {
        reasoningFile = {
          base64: reasoningFileBase64,
          mediaType: delta.file.mediaType,
        };
      }
    }

    if (delta.type === "finish") {
      finishReason = delta.finishReason;
    }

    if (delta.type === "finish-step") {
      hasFinishedStep = true;
      // Read from the part: after a stop, the result's promise rejects at once,
      // and a finished (paid) image would be lost.
      const metadata = delta.providerMetadata;
      if (metadata) {
        // The gateway namespaces Google usage under "vertex" (its serving
        // provider), not "google" — check both, plus xai for grok.
        usageMetadata = (metadata.google?.usageMetadata ??
          metadata.vertex?.usageMetadata ??
          metadata.xai?.usageMetadata) as ImageGenResult["usageMetadata"];
        const cost = metadata.gateway?.cost;
        costUsd = cost ? Number.parseFloat(String(cost)) : 0;

        // Extract a provider generation id for future multi-turn editing.
        const genId =
          (typeof metadata.google?.generationId === "string"
            ? metadata.google.generationId
            : null) ??
          (typeof metadata.vertex?.generationId === "string"
            ? metadata.vertex.generationId
            : null) ??
          (typeof metadata.gateway?.generationId === "string"
            ? metadata.gateway.generationId
            : null) ??
          (typeof metadata.generationId === "string"
            ? metadata.generationId
            : null) ??
          null;
        if (genId) {
          responseId = genId;
        }
      }
    }
  }

  if (!base64 && reasoningFile) {
    console.warn("[image-generation] using the file from reasoning", {
      modelId,
    });
    base64 = reasoningFile.base64;
    mediaType = reasoningFile.mediaType;
  }

  // An aborted streamText ends its stream quietly instead of throwing, and its
  // pull loop drops the chunk read after the abort. A file without the
  // finish-step that carries the cost would be delivered and charged $0, so it
  // counts as a stop too; a stream that finished its step is paid for.
  if (abortSignal.aborted && (!base64 || !hasFinishedStep)) {
    throw abortSignal.reason;
  }

  if (streamError !== undefined) {
    console.error("Image generation stream error:", { modelId, streamError });
    throw toImageGenerationError(streamError, modelId);
  }

  // A stream that finishes with neither a file nor an error delta is still a
  // failure (e.g. the model replied with text or a safety refusal). Log the
  // full shape of what arrived and surface the model's own words on the card —
  // otherwise this ends as a blank "Не удалось сгенерировать" with no trace.
  if (!base64) {
    const preview = textPreview.trim().slice(0, TEXT_PREVIEW_MAX_LENGTH);
    console.error("Image generation produced no file:", {
      modelId,
      finishReason,
      textPreview: preview,
      deltaCounts,
    });
    throw new ImageGenerationError(
      `Image generation produced no file (model ${modelId}, finishReason ${finishReason ?? "unknown"})`,
      preview || undefined
    );
  }

  return { base64, mediaType, usageMetadata, costUsd, responseId };
};

/**
 * Multimodal models that emit images via streamText (e.g. Gemini gateway). A
 * failed edit shows the same card as on the other paths, unless the error has a
 * more precise text of its own (a rejected option, the model's reply).
 */
const multimodalImageProvider: ImageProvider = async (input) => {
  try {
    return await streamMultimodalImage(input);
  } catch (error) {
    const { modelId, uiMessages, abortSignal } = input;
    const hasOwnText =
      error instanceof ImageGenerationError && Boolean(error.userMessage);
    const isEdit = selectSourceUrls(modelId, uiMessages).length > 0;
    if (abortSignal.aborted || hasOwnText || !isEdit) {
      throw error;
    }
    throw await toImageEditError(error, modelId);
  }
};

/** Pick the image provider for a model id. */
export function resolveImageProvider(modelId: string): ImageProvider {
  if (isOpenAIImageModel(modelId)) {
    return openaiImageProvider;
  }
  if (isRecraftModel(modelId)) {
    return recraftImageProvider;
  }
  if (isDedicatedImageModel(modelId)) {
    return dedicatedImageProvider;
  }
  return multimodalImageProvider;
}
