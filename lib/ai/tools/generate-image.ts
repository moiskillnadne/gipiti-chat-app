import { streamText, tool } from "ai";
import z from "zod/v4";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";
import { isFreeUserById } from "@/server/modules/subscription/is-free-user";
import { saveDocument } from "../../db/query/document/save-document";
import { generateUUID } from "../../utils";
import { GATEWAY_MODEL_IDS } from "../gateway-model-ids";
import { buildImageUrlPart } from "../image-file-part";
import { uploadGeneratedImage } from "../media-upload";
import { CHAT_TURN_MAX_RETRIES } from "../sdk-retries";

type ImageUsageMetadata = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
};

export type ImageGenerationUsageAccumulator = {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCost: number;
  generationCount: number;
};

export function createImageUsageAccumulator(): ImageGenerationUsageAccumulator {
  return {
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalCost: 0,
    generationCount: 0,
  };
}

export type ImageRefusalReason = "limit" | "balance";

/** Leave to make one image; `settle` is called once its cost is known. */
export type ImageReservation =
  | { isAllowed: true; settle: () => void }
  | { isAllowed: false; reason: ImageRefusalReason };

/** Decides whether the turn may make one more image. Never throws. */
export type ImageGenerationGate = {
  reserveImage: () => Promise<ImageReservation>;
};

const REFUSAL_CONTENT = {
  limit:
    "The image was not generated: the limit of images in one message is reached. Nothing was charged for it. Tell the user, in the language of their request, that the rest can be made in their next message.",
  balance:
    "The image was not generated: the user's balance is not enough for it. Nothing was charged for it. Tell the user, in the language of their request, that the balance can be topped up at /account.",
} as const;

const buildEmailBonusRefusalContent = (): string =>
  `The image was not generated: the user's balance is not enough for it. Nothing was charged for it. Tell the user, in the language of their request, that confirming their email at /account adds ${formatEmailBonusAmount()} to the balance, or that the balance can be topped up at /account.`;

type ImageToolInput = { prompt: string; editPreviousImage?: boolean };

type ImageToolResult = {
  id: string;
  imageUrl: string | undefined;
  content: string;
  /** Set only when the gate refused the image; the UI picks its text by it. */
  refusalReason?: ImageRefusalReason;
  /** Set on a refusal for balance when the account can get the email bonus. */
  isEmailBonusOffered?: boolean;
};

const refuseImage = async (
  reason: ImageRefusalReason,
  userId: string
): Promise<ImageToolResult> => {
  const refusal = {
    id: generateUUID(),
    imageUrl: undefined,
    refusalReason: reason,
  };
  if (reason === "balance" && (await canGetEmailBonus(userId))) {
    return {
      ...refusal,
      content: buildEmailBonusRefusalContent(),
      isEmailBonusOffered: true,
    };
  }
  return { ...refusal, content: REFUSAL_CONTENT[reason] };
};

/** Run `execute` only when the gate allows one more image. */
const withImageGate =
  (
    gate: ImageGenerationGate | undefined,
    userId: string,
    execute: (input: ImageToolInput) => Promise<ImageToolResult>
  ) =>
  async (input: ImageToolInput): Promise<ImageToolResult> => {
    if (!gate) {
      return execute(input);
    }
    const reservation = await gate.reserveImage();
    if (!reservation.isAllowed) {
      return refuseImage(reservation.reason, userId);
    }
    try {
      return await execute(input);
    } finally {
      reservation.settle();
    }
  };

type GenerateImageProps = {
  userId: string;
  chatId: string;
  usageAccumulator?: ImageGenerationUsageAccumulator;
  /**
   * URL of the most recent image in the conversation (attachment or previously
   * generated). Forwarded to the model as the edit base when the model sets
   * `editPreviousImage`. Resolved per-turn by the caller from chat history.
   */
  latestImageUrl?: string;
  /** Absent: no limit. */
  gate?: ImageGenerationGate;
};

const IMAGE_MODEL_ID = GATEWAY_MODEL_IDS["nano-banana-3"];

export const generateImageTool = ({
  userId,
  usageAccumulator,
  latestImageUrl,
  gate,
}: GenerateImageProps) =>
  tool({
    description: `Generate a new image from a text description, OR edit/refine the most recent image already in the conversation.

Creating vs editing:
- Set "editPreviousImage": true when the user wants to modify, refine, adjust, or build on an image that already exists in the conversation — whether they attached it or you generated it earlier (e.g. "make the sky purple", "remove the background", "now make it brighter"). The current image is attached automatically; pass a concise edit instruction as "prompt".
- Set "editPreviousImage": false (or omit) to create a brand-new image unrelated to any existing one (e.g. "draw a cat").

Use this tool when:
- User explicitly asks to create, draw, generate, or visualize an image
- User requests illustrations, artwork, or visual content
- User asks for visual representations of concepts
- User wants to see what something might look like
- User asks to edit, change, or refine an image already in the chat

Do NOT use this tool when:
- User is asking for information or explanations
- User wants to analyze or discuss existing images without producing a new one
- The request doesn't require visual output
- The request is inappropriate or violates content policies

Prompt-writing best practices:
- Write detailed, descriptive prompts that specify:
  * Subject matter and composition
  * Style (realistic, artistic, cartoon, etc.)
  * Colors and lighting
  * Mood and atmosphere
  * Perspective and framing
- Use "vivid" style for dramatic, hyper-real images
- Use "natural" style for more realistic, subdued images

Example prompt transformation:
- User: "Draw a cat"
- Better prompt: "A fluffy orange tabby cat sitting on a windowsill, warm afternoon sunlight streaming through, photorealistic style with soft bokeh background"`,
    inputSchema: z.object({
      prompt: z.string(),
      modelId: z.string(),
      editPreviousImage: z
        .boolean()
        .optional()
        .describe(
          "Set true to edit/refine the image already in the conversation (an attachment or one you previously generated). The current image is attached automatically; pass a concise edit instruction as `prompt`. Omit or set false to create a brand-new image."
        ),
    }),
    execute: withImageGate(
      gate,
      userId,
      async ({ prompt, editPreviousImage }) => {
        const id = generateUUID();
        let imageUrl: string | undefined;
        let usageMetadata: ImageUsageMetadata | undefined;
        let totalCostUsd: string | undefined;
        let streamError: unknown;
        // SDK 7 delivers a file produced inside the model's reasoning as its own
        // part (SDK 6 sent it as `file`). It is uploaded only if no `file` did.
        let reasoningFile: { base64: string; mediaType: string } | undefined;

        // Forward the existing image as an edit base only when the model asked to
        // edit AND we actually resolved one from history; otherwise text-to-image.
        const isEditing = Boolean(editPreviousImage && latestImageUrl);

        const result =
          isEditing && latestImageUrl
            ? streamText({
                model: IMAGE_MODEL_ID,
                messages: [
                  {
                    role: "user",
                    content: [
                      { type: "text", text: prompt },
                      buildImageUrlPart(latestImageUrl),
                    ],
                  },
                ],
                maxRetries: CHAT_TURN_MAX_RETRIES,
              })
            : streamText({
                model: IMAGE_MODEL_ID,
                prompt,
                maxRetries: CHAT_TURN_MAX_RETRIES,
              });

        for await (const delta of result.stream) {
          const { type } = delta;

          // streamText surfaces provider failures as error deltas, not throws —
          // without this the tool reports a bare "Failed to generate image" and
          // the model can't tell the user why.
          if (type === "error") {
            streamError = (delta as { error?: unknown }).error;
          }

          if (type === "file") {
            // `base64` is the public getter; it also works for a file built from bytes.
            const fileBase64 = delta.file.base64;
            if (fileBase64) {
              imageUrl = await uploadGeneratedImage(
                fileBase64,
                delta.file.mediaType,
                { watermark: await isFreeUserById(userId) }
              );
            }
          }

          if (type === "reasoning-file") {
            const reasoningFileBase64 = delta.file.base64;
            if (reasoningFileBase64) {
              reasoningFile = {
                base64: reasoningFileBase64,
                mediaType: delta.file.mediaType,
              };
            }
          }

          if (type === "finish-step") {
            // Read from the part: after a stop, the result's promise rejects at once.
            const metadata = delta.providerMetadata;

            if (metadata) {
              // The gateway namespaces Google usage under "vertex" (its serving
              // provider), not "google" — check both, plus xai for grok.
              usageMetadata = (metadata.google?.usageMetadata ??
                metadata.vertex?.usageMetadata ??
                metadata.xai?.usageMetadata) as ImageUsageMetadata;
              totalCostUsd = metadata.gateway?.cost?.toString();
            }
          }
        }

        if (!imageUrl && reasoningFile) {
          console.warn("[generate-image] using the file from reasoning", {
            modelId: IMAGE_MODEL_ID,
          });
          imageUrl = await uploadGeneratedImage(
            reasoningFile.base64,
            reasoningFile.mediaType,
            { watermark: await isFreeUserById(userId) }
          );
        }

        if (imageUrl) {
          await saveDocument({
            id,
            title: prompt,
            content: imageUrl,
            kind: "image",
            userId,
          });
        }

        // Update accumulator for merged usage tracking
        if (usageAccumulator) {
          const inputTokens = usageMetadata?.promptTokenCount ?? 0;
          const outputTokens =
            (usageMetadata?.candidatesTokenCount ?? 0) +
            (usageMetadata?.thoughtsTokenCount ?? 0);
          const cost = totalCostUsd ? Number.parseFloat(totalCostUsd) : 0;

          usageAccumulator.totalInputTokens += inputTokens;
          usageAccumulator.totalOutputTokens += outputTokens;
          usageAccumulator.totalCost += cost;
          usageAccumulator.generationCount += 1;
        }

        // Provider cost flows to the chat onEnd charge via usageAccumulator.

        if (streamError !== undefined) {
          console.error("Image generation tool stream error:", {
            modelId: IMAGE_MODEL_ID,
            streamError,
          });
        }

        const failureReason =
          typeof (streamError as { message?: unknown } | undefined)?.message ===
          "string"
            ? ` Reason: ${(streamError as { message: string }).message}`
            : "";

        return {
          id,
          imageUrl,
          content: imageUrl
            ? "Image was generated and uploaded successfully."
            : `Failed to generate image.${failureReason}`,
        };
      }
    ),
  });

export const generateImage = generateImageTool;
