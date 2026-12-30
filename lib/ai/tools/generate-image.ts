import {
  type FilePart,
  type ModelMessage,
  streamText,
  type TextPart,
  tool,
} from "ai";
import z from "zod/v4";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";
import { isFreeUserById } from "@/server/modules/subscription/is-free-user";
import { saveDocument } from "../../db/query/document/save-document";
import { generateUUID } from "../../utils";
import {
  type ChatImage,
  type ImageSelection,
  MAX_SOURCE_IMAGES,
  type NamedImage,
  selectSourceImages,
} from "../chat-images";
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

// Measured on the model with 1 to 4 sources: faces and clothes are kept.
const KEEP_UNMENTIONED_INSTRUCTION =
  "Keep everything the instruction does not mention exactly as it is in the source images: each person's face, age, hair, body, clothes and pose, and the background.";

type ImageToolInput = {
  prompt: string;
  editPreviousImage?: boolean;
  imageRefs?: string[];
};

type ImageToolResult = {
  id: string;
  imageUrl: string | undefined;
  content: string;
  /** Set only when the gate refused the image; the UI picks its text by it. */
  refusalReason?: ImageRefusalReason;
  /** Set on a refusal for balance when the account can get the email bonus. */
  isEmailBonusOffered?: boolean;
  /** Sent back to the model to call again; the chat shows no card for it. */
  needsFix?: boolean;
};

type EditSelection = Extract<ImageSelection, { kind: "edit" }>;

const refuseUnknownRefs = ({
  unknownRefs,
  validNames,
}: Extract<ImageSelection, { kind: "unknownRefs" }>): ImageToolResult => ({
  id: generateUUID(),
  imageUrl: undefined,
  needsFix: true,
  content: `The image was not generated and nothing was charged: there is no picture named ${unknownRefs.join(", ")}. ${
    validNames.length > 0
      ? `The valid names are: ${validNames.join(", ")}. Call again with these, or ask the user which picture they mean.`
      : "This chat has no picture you can name. Call again without imageRefs."
  }`,
});

const refuseUnnamedEdit = ({
  validNames,
}: Extract<ImageSelection, { kind: "refsRequired" }>): ImageToolResult => ({
  id: generateUUID(),
  imageUrl: undefined,
  needsFix: true,
  content: `The image was not generated and nothing was charged: a picture was already drawn in this reply, so name the pictures to edit in imageRefs. The valid names are: ${validNames.join(", ")}.`,
});

const buildEditMessages = (
  prompt: string,
  { images }: EditSelection
): ModelMessage[] => [
  {
    role: "user",
    content: [
      { type: "text", text: `${prompt}\n\n${KEEP_UNMENTIONED_INSTRUCTION}` },
      ...images.flatMap(({ url }, index): (TextPart | FilePart)[] => [
        { type: "text", text: `Image ${index + 1}:` },
        buildImageUrlPart(url),
      ]),
    ],
  },
];

// Without this, most models write the picture into the answer under its card.
const ALREADY_SHOWN_NOTE =
  "The user already sees the picture on a card in the chat, so do not repeat it in your answer as an image or a link. Use its address only in other tools, or when the user asks for the link.";

const buildSuccessContent = (selection: ImageSelection): string => {
  const content = `Image was generated and uploaded successfully. ${ALREADY_SHOWN_NOTE}`;
  if (selection.kind !== "edit" || selection.leftOutCount === 0) {
    return content;
  }
  const used = selection.images.map(({ name }) => name).join(", ");
  return `${content} At most ${MAX_SOURCE_IMAGES} pictures can be used at once: ${used} were used and ${selection.leftOutCount} left out. Tell the user, in the language of their request, which pictures were used.`;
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
const runWithImageGate = async (
  gate: ImageGenerationGate | undefined,
  userId: string,
  execute: () => Promise<ImageToolResult>
): Promise<ImageToolResult> => {
  if (!gate) {
    return execute();
  }
  const reservation = await gate.reserveImage();
  if (!reservation.isAllowed) {
    return refuseImage(reservation.reason, userId);
  }
  try {
    return await execute();
  } finally {
    reservation.settle();
  }
};

type GenerateImageProps = {
  userId: string;
  chatId: string;
  usageAccumulator?: ImageGenerationUsageAccumulator;
  /** The pictures of the chat history, oldest first (`listChatImages`). */
  chatImages: ChatImage[];
  /** Absent: no limit. */
  gate?: ImageGenerationGate;
};

const IMAGE_MODEL_ID = GATEWAY_MODEL_IDS["nano-banana-3"];

export const generateImageTool = ({
  userId,
  chatId,
  usageAccumulator,
  chatImages,
  gate,
}: GenerateImageProps) => {
  // The tool is built per turn: what this turn draws can be named by the next call.
  const turnImages: NamedImage[] = [];

  const drawImage = async (
    prompt: string,
    selection: ImageSelection
  ): Promise<ImageToolResult> => {
    const id = generateUUID();
    let imageUrl: string | undefined;
    let usageMetadata: ImageUsageMetadata | undefined;
    let totalCostUsd: string | undefined;
    let streamError: unknown;
    // SDK 7 delivers a file produced inside the model's reasoning as its own
    // part (SDK 6 sent it as `file`). It is uploaded only if no `file` did.
    let reasoningFile: { base64: string; mediaType: string } | undefined;

    if (selection.kind === "edit") {
      console.info("[chat-image] edit", {
        chatId,
        usedCount: selection.images.length,
        leftOutCount: selection.leftOutCount,
        pickedBy: selection.pickedBy,
      });
    }

    const result =
      selection.kind === "edit"
        ? streamText({
            model: IMAGE_MODEL_ID,
            messages: buildEditMessages(prompt, selection),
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

    if (imageUrl) {
      turnImages.push({ name: id, url: imageUrl });
    }

    return {
      id,
      imageUrl,
      content: imageUrl
        ? buildSuccessContent(selection)
        : `Failed to generate image.${failureReason}`,
    };
  };

  return tool({
    description: `Create a new image from a text description, or edit and combine pictures of this chat. Use it only when the user wants a picture drawn or changed, not to discuss or analyse one.

New image: write a detailed prompt (subject, composition, style, colours, lighting).

Editing: the user's photos are labelled [photo-N]; a generated picture is named by the \`id\` in its result. Put the ones to use in \`imageRefs\` (at most ${MAX_SOURCE_IMAGES}: all the people or objects to be combined) and call them "image 1", "image 2" in \`prompt\`, in the order of \`imageRefs\`. Ask in \`prompt\` only for what the user asked: do not invent new clothes, poses or other changes. To go back to an earlier version, pass its id. If it is unclear which pictures to use or what to do with them, ask the user first. Never show these names to the user: say "the first photo".`,
    inputSchema: z.object({
      prompt: z.string(),
      modelId: z.string(),
      editPreviousImage: z
        .boolean()
        .optional()
        .describe(
          "Set true to edit a picture of the chat. Without `imageRefs`, the photos of the user's last message are used, or else the latest picture."
        ),
      imageRefs: z
        .array(z.string())
        .optional()
        .describe(
          "Names of the pictures to edit or combine: photo-N or the id of a generated picture."
        ),
    }),
    execute: async ({
      prompt,
      editPreviousImage,
      imageRefs,
    }: ImageToolInput): Promise<ImageToolResult> => {
      // Before the gate: a wrong name costs nothing and takes no place.
      const selection = selectSourceImages({
        chatImages,
        turnImages,
        imageRefs,
        editPreviousImage,
      });
      if (selection.kind === "unknownRefs") {
        return refuseUnknownRefs(selection);
      }
      if (selection.kind === "refsRequired") {
        return refuseUnnamedEdit(selection);
      }
      return await runWithImageGate(gate, userId, () =>
        drawImage(prompt, selection)
      );
    },
  });
};

export const generateImage = generateImageTool;
