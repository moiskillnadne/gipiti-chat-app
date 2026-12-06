import { geolocation } from "@vercel/functions";
import { after } from "next/server";
import type { Session } from "next-auth";
import { generateTitleFromUserMessage } from "@/lib/ai/generate-chat-title";
import {
  getMediaCostEstimateUsd,
  supportsToolCalling,
  validateImageGenSetting,
  validateThinkingSetting,
  validateVideoGenSetting,
} from "@/lib/ai/models";
import type { ProjectContextInput, RequestHints } from "@/lib/ai/prompts";
import { calculateOptimalStepLimit } from "@/lib/ai/step-calculator";
import { createImageUsageAccumulator } from "@/lib/ai/tools/generate-image";
import { ChatSDKError } from "@/lib/errors";
import { isInterruptedMessage } from "@/lib/messages/interrupted";
import type { ChatMessage } from "@/lib/types";
import { generateUUID } from "@/lib/utils";
import { checkTurnBalance } from "@/server/modules/billing/turn-balance";
import { createStreamId } from "@/server/modules/chat/queries/create-stream-id";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { saveChat } from "@/server/modules/chat/queries/save-chat";
import { saveMessages } from "@/server/modules/chat/queries/save-messages";
import { updateChatTitle } from "@/server/modules/chat/queries/update-chat-title";
import { convertToUIMessages } from "@/server/modules/chat/to-ui-messages";
import { getProjectById } from "@/server/modules/projects/queries/get-project-by-id";
import { incrementProjectUsage } from "@/server/modules/projects/queries/increment-project-usage";
import type { PostRequestBody } from "../schema";
import type { ChatTurnContext } from "./context";
import { pinTurnModel } from "./pin-turn-model";
import { resolveChatMode, resolveRequestedModel } from "./resolve-mode";
import type { TurnModel } from "./resolve-turn-model";
import type { TurnAbort } from "./turn-abort";
import { createTurnSettlement } from "./turn-lifecycle";
import { resolveUserMessageCreatedAt } from "./turn-superseded";

const PLACEHOLDER_TITLE_MAX_LENGTH = 80;

type ChatPart = ChatMessage["parts"][number];
type ProviderMetadataMap = Record<string, Record<string, unknown>>;

/** Part types that `convertToModelMessages` turns into actual model content. */
const MODEL_CONTENT_PART_TYPES = new Set(["text", "reasoning", "file"]);

const isModelContentPart = (part: ChatPart): boolean =>
  MODEL_CONTENT_PART_TYPES.has(part.type) ||
  part.type === "dynamic-tool" ||
  part.type.startsWith("tool-");

/**
 * Drop the `thoughtSignature` from a provider-metadata map (under any provider
 * key — Gemini stores it under `vertex` or `google` depending on which backend
 * the Gateway routed to). Returns the same reference when nothing changed.
 */
const stripSignatureFromMetadata = (
  metadata: ProviderMetadataMap | undefined
): ProviderMetadataMap | undefined => {
  if (!metadata) {
    return metadata;
  }

  let changed = false;
  const cleaned: ProviderMetadataMap = {};
  for (const [provider, values] of Object.entries(metadata)) {
    if (values && typeof values === "object" && "thoughtSignature" in values) {
      const withoutSignature: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(values)) {
        if (key !== "thoughtSignature") {
          withoutSignature[key] = value;
        }
      }
      cleaned[provider] = withoutSignature;
      changed = true;
    } else {
      cleaned[provider] = values;
    }
  }

  return changed ? cleaned : metadata;
};

/**
 * Remove any persisted Gemini `thoughtSignature` from a part's `providerMetadata`
 * (text/reasoning/file) and `callProviderMetadata` (tool calls). Signatures are
 * backend-specific and the Gateway routes vertex/google non-deterministically,
 * so a replayed signature trips a 400 "Corrupted thought signature" when the
 * replay backend differs from the minting one. Past-turn signatures aren't
 * required by Gemini (only the in-flight turn, which streamText tracks in
 * memory), so this is safe. (GIPITI-82)
 */
const stripThoughtSignature = (part: ChatPart): ChatPart => {
  const carrier = part as {
    providerMetadata?: ProviderMetadataMap;
    callProviderMetadata?: ProviderMetadataMap;
  };

  if (!(carrier.providerMetadata || carrier.callProviderMetadata)) {
    return part;
  }

  const providerMetadata = stripSignatureFromMetadata(carrier.providerMetadata);
  const callProviderMetadata = stripSignatureFromMetadata(
    carrier.callProviderMetadata
  );

  if (
    providerMetadata === carrier.providerMetadata &&
    callProviderMetadata === carrier.callProviderMetadata
  ) {
    return part;
  }

  return {
    ...part,
    ...(carrier.providerMetadata !== undefined && { providerMetadata }),
    ...(carrier.callProviderMetadata !== undefined && { callProviderMetadata }),
  } as ChatPart;
};

/**
 * Normalize historical assistant messages before inference:
 *  1. Strip persisted Gemini thought signatures (see `stripThoughtSignature`).
 *  2. Drop reasoning parts to avoid cross-provider incompatibilities (e.g.
 *     Anthropic reasoning replayed to OpenAI) — kept only when removing them
 *     would leave no text part, to preserve the message shape.
 *  3. Skip content-less assistant turns (e.g. a prior failed turn persisted as
 *     data-only) — they convert to empty content and the Gateway rejects them
 *     with "must include at least one parts field".
 *  4. Turns the user stopped (`data-interrupted`) never keep reasoning (a
 *     reasoning-only message is not valid assistant content) nor blank text
 *     parts; the data parts themselves are ignored by `convertToModelMessages`.
 */
function sanitizeHistory(messages: ChatMessage[]): ChatMessage[] {
  const sanitized: ChatMessage[] = [];

  for (const message of messages) {
    if (message.role !== "assistant" || !message.parts) {
      sanitized.push(message);
      continue;
    }

    const strippedParts = message.parts.map(stripThoughtSignature);

    const interrupted = isInterruptedMessage(message);
    const withoutReasoning = strippedParts.filter(
      (p) =>
        p.type !== "reasoning" &&
        !(interrupted && p.type === "text" && p.text.trim() === "")
    );
    const parts =
      interrupted || withoutReasoning.some((p) => p.type === "text")
        ? withoutReasoning
        : strippedParts;

    if (!parts.some(isModelContentPart)) {
      continue;
    }

    sanitized.push({ ...message, parts });
  }

  return sanitized;
}

/**
 * Authorize and set up one chat turn: verify ownership of the chat (read by
 * `resolveTurnModel`, not again here), pin the turn model, validate the
 * settings against it, load the project/balance, save a new chat (with
 * background title and its model), persist the user message, create the
 * resumable stream id, and build the sanitized message history.
 *
 * Throws ChatSDKError("forbidden:chat") when the chat belongs to another user,
 * and ChatSDKError("conflict:chat") when the pin lost a race to a model of
 * another mode.
 * The returned context carries `balanceCheck` (the balance against this turn's
 * minimum); the caller enforces the gate after this resolves so the user
 * message is already saved (no client-side 404). The caller holds the user's
 * turn slot for the mode before calling, so the balance read here includes the
 * charge of the previous turn of that kind.
 */
export async function prepareChatTurn(
  body: PostRequestBody,
  session: Session,
  request: Request,
  turn: { turnAbort: TurnAbort; turnModel: TurnModel }
): Promise<ChatTurnContext> {
  const {
    id,
    message,
    selectedChatModel: requestedChatModel,
    thinkingSetting: rawThinkingSetting,
    imageGenSetting: rawImageGenSetting,
    videoGenSetting: rawVideoGenSetting,
    selectedProjectId,
    webSearchEnabled = true,
  } = body;

  const userId = session.user.id;

  const { existingChat } = turn.turnModel;
  if (existingChat && existingChat.userId !== userId) {
    throw new ChatSDKError("forbidden:chat");
  }

  // The chat's model, not the request's: a chat answers on one model. The
  // body's settings were made for the model the request named, so they apply
  // only when that is the model the turn runs on; otherwise the turn runs on
  // the defaults of the chat's model.
  const model = await pinTurnModel({
    turnModel: turn.turnModel,
    chatId: id,
    userId,
  });
  const isRequestedModel = model === resolveRequestedModel(requestedChatModel);
  const thinkingSetting = validateThinkingSetting(
    model,
    isRequestedModel ? rawThinkingSetting : undefined
  );
  const imageGenSetting = validateImageGenSetting(
    model,
    isRequestedModel ? rawImageGenSetting : undefined
  );
  const videoGenSetting = validateVideoGenSetting(
    model,
    isRequestedModel ? rawVideoGenSetting : undefined
  );

  // Models without function calling (Perplexity Sonar) run without tools,
  // which lowers the step budget. Text-only reasoning models (GLM, DeepSeek V4)
  // still get the full tool set in text-chat.ts, so they keep their budget.
  // This flag feeds the step-limit calculation only.
  const toolsDisabled = !supportsToolCalling(model);
  const stepLimit = calculateOptimalStepLimit({
    modelId: model,
    thinkingSetting,
    hasWebSearch: webSearchEnabled && !toolsDisabled,
    hasImageGeneration: !toolsDisabled,
  });

  // Independent pre-stream reads in parallel.
  const [balanceCheck, projectRow] = await Promise.all([
    checkTurnBalance({
      userId,
      mode: resolveChatMode(model),
      estimatedCostUsd: getMediaCostEstimateUsd(model),
    }),
    selectedProjectId
      ? getProjectById({ id: selectedProjectId })
      : Promise.resolve(undefined),
  ]);

  const projectContext: ProjectContextInput | null =
    projectRow && projectRow.userId === userId
      ? { name: projectRow.name, contextEntries: projectRow.contextEntries }
      : null;

  if (!existingChat) {
    // Save chat with a placeholder title; generate the AI title in background.
    const textPart = message.parts.find((p) => p.type === "text");
    const placeholderTitle =
      textPart?.type === "text"
        ? textPart.text.substring(0, PLACEHOLDER_TITLE_MAX_LENGTH)
        : "New Chat";

    await saveChat({ id, userId, title: placeholderTitle, modelId: model });

    after(async () => {
      try {
        const aiTitle = await generateTitleFromUserMessage({ message });
        await updateChatTitle({ chatId: id, title: aiTitle });
      } catch (error) {
        console.error("Background title generation failed:", error);
      }
    });
  }

  const { longitude, latitude, city, country } = geolocation(request);
  const requestHints: RequestHints = { longitude, latitude, city, country };

  // Independent data-prep writes/reads in parallel.
  const streamId = generateUUID();
  const newMessageCreatedAt = new Date();
  const [messagesFromDb] = await Promise.all([
    getMessagesByChatId({ id }),
    saveMessages({
      messages: [
        {
          chatId: id,
          id: message.id,
          role: "user",
          parts: message.parts,
          attachments: [],
          createdAt: newMessageCreatedAt,
          modelId: null,
        },
      ],
    }),
    createStreamId({
      streamId,
      chatId: id,
      createdAt: newMessageCreatedAt,
    }),
  ]);

  // Regenerate re-sends a stored user message (the insert above is then a
  // no-op), so its stored timestamp, not the new one, identifies it.
  const userMessageCreatedAt = resolveUserMessageCreatedAt(
    messagesFromDb,
    message.id,
    newMessageCreatedAt
  );

  const uiMessages = sanitizeHistory([
    ...convertToUIMessages(messagesFromDb),
    message,
  ]);

  // Fire-and-forget usage increment for the active project, once per turn that
  // reaches the inference path.
  if (projectRow && projectRow.userId === userId) {
    const projectIdToIncrement = projectRow.id;
    after(async () => {
      try {
        await incrementProjectUsage({ id: projectIdToIncrement, userId });
      } catch (error) {
        console.error("Background project usage increment failed:", error);
      }
    });
  }

  return {
    session,
    userId,
    chatId: id,
    streamId,
    message,
    userMessageCreatedAt,
    turnId: body.turnId ?? message.id,
    uiMessages,
    model,
    thinkingSetting,
    imageGenSetting,
    videoGenSetting,
    previousGenerationId: body.previousGenerationId,
    webSearchEnabled,
    stepLimit,
    requestHints,
    projectContext,
    imageUsageAccumulator: createImageUsageAccumulator(),
    lastUsage: {},
    balanceCheck,
    turnAbort: turn.turnAbort,
    turnSettlement: createTurnSettlement(),
  };
}
