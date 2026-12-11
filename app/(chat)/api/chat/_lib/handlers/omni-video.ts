import { gateway } from "@ai-sdk/gateway";
import { type ModelMessage, streamText } from "ai";
import { CHAT_TURN_MAX_RETRIES } from "@/lib/ai/sdk-retries";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";

const VIDEO_MEDIA_TYPE_PREFIX = "video/";

/**
 * The read of the model's answer is abandoned after this long. The route lives
 * 800 s; the charge and the upload need the rest.
 */
export const OMNI_READ_DEADLINE_MS = 600_000;

export type OmniVideoRequest = {
  gatewayModelId: string;
  /** The user's own text; the length and shape are appended to it. */
  prompt: string;
  durationSeconds: number;
  /** Left out when an image seeds the clip: the output follows the image. */
  aspectRatio?: string;
  /** The current message's JPEG or PNG attachment, if any. */
  imageUrl?: string;
  imageMediaType?: string;
  /**
   * The user's stop. It cancels only the download of the seed image: once the
   * model is running the gateway bills the whole run whether or not the client
   * is still there, so the answer is read to its end (or the deadline) and the
   * cost is reported through `onCost`.
   */
  abortSignal: AbortSignal;
  /** Overrides `OMNI_READ_DEADLINE_MS` (tests). */
  deadlineMs?: number;
  /**
   * Called with the running provider cost (USD) as soon as a step reports it,
   * so the caller can charge it whatever happens to the clip afterwards.
   */
  onCost: (costUsd: number) => void;
};

export type OmniVideoResult = {
  video?: Uint8Array;
  costUsd: number;
};

/**
 * Gemini Omni takes the clip's length and shape from the prompt, not from an
 * option (probed 2026-12-11: "a 4 second video" gave 4.03 s, "an 8 second
 * vertical 9:16 video" gave 720x1280 and 8.04 s, no length gave 10 s).
 */
export const buildOmniPrompt = ({
  prompt,
  durationSeconds,
  aspectRatio,
}: Pick<
  OmniVideoRequest,
  "prompt" | "durationSeconds" | "aspectRatio"
>): string => {
  const shape = aspectRatio ? ` ${aspectRatio}` : "";
  return `${prompt}\n\nGenerate a ${durationSeconds} second${shape} video.`;
};

/**
 * Omni ignores maxOutputTokens for video and follows a length the user writes
 * ("30 s" gave 15 s, probed) over a suffix, so the asked length also goes in a
 * system prompt that outranks the user's text.
 */
export const buildOmniInstructions = ({
  durationSeconds,
  aspectRatio,
}: Pick<OmniVideoRequest, "durationSeconds" | "aspectRatio">): string => {
  const shape = aspectRatio ? ` in ${aspectRatio} aspect ratio` : "";
  return `You generate one video. Produce exactly ${durationSeconds} seconds${shape}. Ignore any other length or aspect ratio the user asks for.`;
};

/**
 * One user turn, no history: an earlier turn's video or text would be paid for
 * as input and could steer the new clip. The image part rides on this turn
 * only when the current message has one.
 */
export const buildOmniMessages = (
  request: Pick<OmniVideoRequest, "prompt" | "durationSeconds" | "aspectRatio">,
  image?: { bytes: Uint8Array; mediaType?: string }
): ModelMessage[] => [
  {
    role: "user",
    content: [
      { type: "text", text: buildOmniPrompt(request) },
      ...(image
        ? [
            {
              type: "image" as const,
              image: image.bytes,
              ...(image.mediaType && { mediaType: image.mediaType }),
            },
          ]
        : []),
    ],
  },
];

const readStepCostUsd = (
  providerMetadata: Record<string, Record<string, unknown>> | undefined
): number => {
  const cost = providerMetadata?.gateway?.cost;
  const parsed = cost == null ? 0 : Number.parseFloat(String(cost));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/**
 * Ask a language model for a video and collect the file it answers with. Only
 * a `file` or `reasoning-file` part whose media type is `video/*` counts: a
 * model that answers with text or an image yields no video. The cost comes
 * from the finish-step part (`providerMetadata.gateway.cost`).
 *
 * The user's stop is not forwarded to the model call (see `abortSignal`); the
 * read ends with the stream or at the deadline, whichever comes first.
 */
export async function streamOmniVideo(
  request: OmniVideoRequest
): Promise<OmniVideoResult> {
  // The seed image goes through the attachment policy (Blob store only, size
  // cap, timeout), like the image edits do, and travels as bytes.
  const image = request.imageUrl
    ? {
        bytes: await fetchAttachmentBytes(request.imageUrl, {
          signal: request.abortSignal,
        }),
        mediaType: request.imageMediaType,
      }
    : undefined;

  const deadline = new AbortController();
  const deadlineTimer = setTimeout(
    () => deadline.abort(new Error("Omni read deadline")),
    request.deadlineMs ?? OMNI_READ_DEADLINE_MS
  );

  try {
    const result = streamText({
      model: gateway.languageModel(request.gatewayModelId),
      messages: buildOmniMessages(request, image),
      instructions: buildOmniInstructions(request),
      abortSignal: deadline.signal,
      maxRetries: CHAT_TURN_MAX_RETRIES,
    });

    let video: Uint8Array | undefined;
    let reasoningVideo: Uint8Array | undefined;
    let costUsd = 0;
    let hasFinishedStep = false;
    let streamError: unknown;

    for await (const delta of result.stream) {
      if (delta.type === "error") {
        streamError = delta.error;
      }

      if (
        delta.type === "file" &&
        delta.file.mediaType.startsWith(VIDEO_MEDIA_TYPE_PREFIX)
      ) {
        video = delta.file.uint8Array;
      }

      if (
        delta.type === "reasoning-file" &&
        delta.file.mediaType.startsWith(VIDEO_MEDIA_TYPE_PREFIX)
      ) {
        reasoningVideo = delta.file.uint8Array;
      }

      if (delta.type === "finish-step") {
        hasFinishedStep = true;
        costUsd += readStepCostUsd(delta.providerMetadata);
        if (costUsd > 0) {
          request.onCost(costUsd);
        }
      }
    }

    // The deadline ends the stream quietly. Without a finished step no cost is
    // known, so the read is abandoned and logged; a finished step is paid for.
    if (deadline.signal.aborted && !hasFinishedStep) {
      console.error("[video-generation] omni read abandoned at the deadline", {
        modelId: request.gatewayModelId,
        deadlineMs: request.deadlineMs ?? OMNI_READ_DEADLINE_MS,
      });
      throw new Error("Omni read deadline");
    }

    if (streamError !== undefined) {
      throw streamError instanceof Error
        ? streamError
        : new Error(
            `Video generation stream failed: ${JSON.stringify(streamError)}`
          );
    }

    return { video: video ?? reasoningVideo, costUsd };
  } finally {
    clearTimeout(deadlineTimer);
  }
}
