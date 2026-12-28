import { gateway } from "@ai-sdk/gateway";
import { experimental_generateVideo as generateVideo } from "ai";
import { uploadGeneratedVideo } from "@/lib/ai/media-upload";
import {
  getMediaCostEstimateUsd,
  getVideoGenConfig,
  normalizeAspectRatio,
  type VideoGenConfig,
  type VideoGenSetting,
} from "@/lib/ai/models";
import { CHAT_TURN_MAX_RETRIES } from "@/lib/ai/sdk-retries";
import { saveDocument } from "@/lib/db/query/document/save-document";
import { ChatSDKError } from "@/lib/errors";
import type { AppUsage } from "@/lib/usage";
import { generateUUID } from "@/lib/utils";
import { VIDEO_DESCRIPTION } from "@/server/modules/billing/usage-debit-kind";
import { alertMediaWithoutCost } from "../alert-media-without-cost";
import { chargeUsageSafe } from "../charge";
import type { ChatTurnContext, StreamWriter } from "../context";
import {
  createMediaPartWriter,
  MEDIA_FILE_TYPES,
  type MediaPartBase,
} from "../media-part";
import { streamOmniVideo } from "./omni-video";

const DEFAULT_VIDEO_ASPECT_RATIO = "16:9";
// Re-emit the (reconciled) "generating" part on this cadence to keep the
// connection alive through the long video generation.
const KEEPALIVE_INTERVAL_MS = 15_000;
const IMAGE_TO_VIDEO_MEDIA_TYPES = new Set(["image/jpeg", "image/png"]);

/**
 * Provider-specific settings the gateway does not take as top-level params:
 * Grok resolution and Kling render mode travel via providerOptions.
 */
const buildVideoProviderOptions = (
  config: VideoGenConfig,
  settings: VideoGenSetting | undefined
): Record<string, Record<string, string>> | undefined => {
  if (
    (config.gatewayModelId.startsWith("xai/") ||
      config.gatewayModelId.startsWith("spacexai/")) &&
    settings?.resolution
  ) {
    // spacexai/ ids still read resolution from the "xai" namespace: with
    // { xai: { resolution } } alone, grok-imagine-video-1.5 returned 848x480
    // billed $0.08/s for "480p" and 1280x720 billed $0.14/s for "720p"
    // (probed 2026-10-29).
    return { xai: { resolution: settings.resolution } };
  }
  if (config.gatewayModelId.startsWith("klingai/") && settings?.mode) {
    return { klingai: { mode: settings.mode } };
  }
  return;
};

/**
 * The top-level `resolution` to send, or undefined to leave the provider's
 * default. Veo takes the picker's "720p"/"1080p" as is (Grok's goes through
 * providerOptions); a model with `resolutionTokens` sends the mapped token; a
 * model with a fixed resolution always sends it, on image-to-video too.
 */
const resolveVideoResolution = (
  config: VideoGenConfig,
  settings: VideoGenSetting | undefined
): string | undefined => {
  if (config.resolutionTokens) {
    const pickerValue = settings?.resolution ?? config.resolution?.default;
    return config.resolutionTokens[pickerValue ?? ""];
  }
  const veoResolution = config.gatewayModelId.startsWith("google/veo")
    ? settings?.resolution
    : undefined;
  return veoResolution ?? config.fixedResolution;
};

/**
 * Run a direct video-generation turn: optional image-to-video seeding, a
 * keep-alive heartbeat to hold the connection through the long generation,
 * upload, Document persistence, a balance charge for the provider cost read
 * from gateway metadata, and a usage event carrying the wall-clock duration.
 */
export async function runVideoGeneration(
  ctx: ChatTurnContext,
  writer: StreamWriter
): Promise<void> {
  const userPrompt =
    ctx.message.parts.find((part) => part.type === "text")?.text ?? null;
  if (!userPrompt) {
    throw new ChatSDKError("bad_request:api");
  }

  const videoConfig = getVideoGenConfig(ctx.model);
  // Gemini Omni answers with the clip as a file part of a language model call.
  const isLanguageModelTransport = videoConfig.transport === "language-model";

  // Seed image-to-video generation from the first image attachment, if any.
  // Text-to-video-only models never receive an image, even when one is attached.
  const imageAttachment =
    videoConfig.imageInput === "unsupported"
      ? undefined
      : ctx.message.parts.find(
          (part) =>
            part.type === "file" &&
            IMAGE_TO_VIDEO_MEDIA_TYPES.has(part.mediaType)
        );
  const referenceImageUrl =
    imageAttachment?.type === "file" ? imageAttachment.url : undefined;

  const documentId = generateUUID();
  const generationStartTime = Date.now();

  const settings = ctx.videoGenSetting;
  // With a seed image the output follows the image's own shape — an explicit
  // ratio is ignored (Kling/Seedance) or stretches the image (Grok), so it is
  // only sent for pure text-to-video, unless the model needs it
  // (`isAspectRatioSentWithImage`).
  const isShapeFromImage =
    referenceImageUrl !== undefined && !videoConfig.isAspectRatioSentWithImage;
  const aspectRatio = isShapeFromImage
    ? undefined
    : (settings?.aspectRatio ??
      videoConfig.aspectRatio?.default ??
      DEFAULT_VIDEO_ASPECT_RATIO);
  const durationSeconds = settings?.duration
    ? Number.parseInt(settings.duration, 10)
    : videoConfig.durationSeconds;
  const resolution = resolveVideoResolution(videoConfig, settings);
  const providerOptions = buildVideoProviderOptions(videoConfig, settings);
  const cardAspectRatio = normalizeAspectRatio(aspectRatio);

  const mediaPartBase: MediaPartBase = {
    documentId,
    mediaType: "video",
    prompt: userPrompt,
    modelId: ctx.model,
    aspectRatio: cardAspectRatio,
  };
  const writeMedia = createMediaPartWriter(ctx, writer, mediaPartBase);

  // Image-to-video models cannot generate without a seed image; surface the
  // error card instead of letting the gateway fail with a raw provider error.
  if (videoConfig.imageInput === "required" && !referenceImageUrl) {
    writeMedia("error");
    ctx.turnOutcome = "completed";
    return;
  }

  const writeGenerating = () => {
    writeMedia("generating");
  };

  // Drive the media-preview card and keep the connection alive during the long
  // generation by re-emitting the same reconcilable "generating" part.
  writeGenerating();
  const keepAliveInterval = setInterval(writeGenerating, KEEPALIVE_INTERVAL_MS);

  let videoUrl: string | undefined;
  let costUsd = 0;
  // A stop is honoured only while the provider is still working: once it has
  // returned, the result is paid for and is delivered.
  let isProviderResolved = false;
  try {
    let videoBytes: Uint8Array | undefined;

    if (isLanguageModelTransport) {
      // The user's stop and the read deadline both end the call; a clip that
      // had fully arrived before the stop is still delivered (see streamOmniVideo).
      const omni = await streamOmniVideo({
        gatewayModelId: videoConfig.gatewayModelId,
        prompt: userPrompt,
        durationSeconds,
        aspectRatio,
        imageUrl: referenceImageUrl,
        imageMediaType:
          imageAttachment?.type === "file"
            ? imageAttachment.mediaType
            : undefined,
        abortSignal: ctx.turnAbort.signal,
      });
      isProviderResolved = true;
      clearInterval(keepAliveInterval);
      costUsd = omni.costUsd;
      videoBytes = omni.video;
    } else {
      const videoPrompt = referenceImageUrl
        ? { image: referenceImageUrl, text: userPrompt }
        : userPrompt;

      const result = await generateVideo({
        model: gateway.videoModel(videoConfig.gatewayModelId),
        prompt: videoPrompt,
        ...(aspectRatio && {
          aspectRatio: aspectRatio as `${number}:${number}`,
        }),
        duration: durationSeconds,
        // The gateway takes Veo resolution as a "720p"/"1080p" token even
        // though the SDK types the param as pixel dims. HappyWan's "480P" is
        // the same kind of token; Kling 4.5 takes real pixel dims.
        ...(resolution && {
          resolution: resolution as `${number}x${number}`,
        }),
        ...(providerOptions && { providerOptions }),
        abortSignal: ctx.turnAbort.signal,
        maxRetries: CHAT_TURN_MAX_RETRIES,
      });

      isProviderResolved = true;
      clearInterval(keepAliveInterval);

      // Read the provider USD cost from gateway metadata, mirroring image
      // generation (see _lib/image/providers.ts).
      const gatewayCost = (
        result.providerMetadata?.gateway as Record<string, unknown> | undefined
      )?.cost;
      costUsd =
        gatewayCost == null ? 0 : Number.parseFloat(String(gatewayCost));
      videoBytes = result.video?.uint8Array;
    }

    if (videoBytes) {
      videoUrl = await uploadGeneratedVideo(videoBytes);
    }
  } catch (error) {
    // Cleared first: a keep-alive tick after the final part would resurrect the
    // card as "generating".
    clearInterval(keepAliveInterval);
    if (ctx.turnAbort.signal.aborted && !isProviderResolved) {
      console.info("[media-stop]", {
        chatId: ctx.chatId,
        modelId: ctx.model,
        mediaType: "video",
        elapsedMs: Date.now() - generationStartTime,
      });
      writeMedia("stopped");
      ctx.turnOutcome = "aborted";
      return;
    }
    console.error("Video generation failed:", { modelId: ctx.model, error });
    writeMedia("error");
    ctx.turnOutcome = "completed";
    return;
  }

  ctx.turnOutcome = "completed";

  if (!videoUrl) {
    console.error("Video generation returned no video:", {
      modelId: ctx.model,
    });
    writeMedia("error");
    return;
  }

  const generationDuration = Math.round(
    (Date.now() - generationStartTime) / 1000
  );
  const responseId = `vgen-${generateUUID()}`;

  // Omni's length follows the prompt and may differ from the asked one, so its
  // card does not claim one.
  writeMedia("done", {
    url: videoUrl,
    ...(!isLanguageModelTransport && { durationSeconds }),
  });
  writer.write({
    type: "file",
    mediaType: MEDIA_FILE_TYPES.video,
    url: videoUrl,
  });

  await saveDocument({
    id: documentId,
    title: userPrompt,
    content: videoUrl,
    kind: "video",
    userId: ctx.userId,
    generationId: responseId,
  });

  if (costUsd <= 0) {
    console.warn(
      `Gateway returned no video cost for model "${ctx.model}"; skipping charge`
    );
    alertMediaWithoutCost({
      mediaType: "video",
      modelId: ctx.model,
      userId: ctx.userId,
      chatId: ctx.chatId,
    });
  }

  // Nothing caps an Omni clip (no output cap, no system prompt), and a
  // per-second estimate is wrong if the provider ignores a setting, so a run
  // that overshoots the estimate of its own settings is logged to be seen.
  const isEstimateWatched =
    isLanguageModelTransport || videoConfig.usdPerSecond !== undefined;
  const estimatedCostUsd = isEstimateWatched
    ? getMediaCostEstimateUsd(ctx.model, settings)
    : undefined;
  if (estimatedCostUsd !== undefined && costUsd > estimatedCostUsd) {
    const label = isLanguageModelTransport ? "omni cost" : "cost";
    console.warn(`[video-generation] ${label} above the estimate`, {
      chatId: ctx.chatId,
      modelId: ctx.model,
      costUsd,
      estimatedCostUsd,
    });
  }

  // Charge the provider USD cost to the user's balance (no-ops when costUsd
  // is 0). Mirrors the image-generation charge site. A user pays only for a
  // result delivered: a failed, stopped or empty turn returns above uncharged.
  await chargeUsageSafe(
    {
      userId: ctx.userId,
      usdCost: costUsd,
      modelId: ctx.model,
      chatId: ctx.chatId,
      description: VIDEO_DESCRIPTION,
    },
    "video generation usage"
  );

  const directVideoUsage: AppUsage = {
    modelId: ctx.model,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    inputCost: 0,
    outputCost: costUsd,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
  };

  writer.write({
    type: "data-usage",
    data: {
      ...directVideoUsage,
      generationDurationSeconds: generationDuration,
    },
  });
}
