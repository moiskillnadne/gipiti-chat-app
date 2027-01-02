import { geolocation } from "@vercel/functions";
import { after } from "next/server";
import { hasClaudeThoughtTitles } from "@/lib/ai/claude-thought-titles";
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
import { getAskedQuestions } from "@/lib/chat/ask-user";
import { getPlaceholderTitle } from "@/lib/chat/placeholder-title";
import { ChatSDKError } from "@/lib/errors";
import { isInterruptedMessage } from "@/lib/messages/interrupted";
import type { ChatMessage } from "@/lib/types";
import { generateUUID } from "@/lib/utils";
import { readChatQuestionsFlag } from "@/server/http/read-chat-questions-flag";
import { readChatSearchAccess } from "@/server/http/read-chat-search-flag";
import { readClaudeThoughtTitlesFlag } from "@/server/http/read-claude-thought-titles-flag";
import { readEnabledIntegrations } from "@/server/http/read-enabled-integrations";
import { scheduleMessageMemoryPass } from "@/server/http/schedule-memory-pass";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { checkTurnBalance } from "@/server/modules/billing/turn-balance";
import { createStreamId } from "@/server/modules/chat/queries/create-stream-id";
import { getMessageOutlineByChatId } from "@/server/modules/chat/queries/get-message-outline-by-chat-id";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { saveChat } from "@/server/modules/chat/queries/save-chat";
import { saveMessages } from "@/server/modules/chat/queries/save-messages";
import { updateChatTitle } from "@/server/modules/chat/queries/update-chat-title";
import { convertToUIMessages } from "@/server/modules/chat/to-ui-messages";
import { applyActionOutcomes } from "@/server/modules/integrations/apply-action-outcomes";
import { listTurnIntegrations } from "@/server/modules/integrations/turn-integrations";
import { loadProjectFilesContext } from "@/server/modules/projects/file-text/load-project-files-context";
import { getProjectById } from "@/server/modules/projects/queries/get-project-by-id";
import { incrementProjectUsage } from "@/server/modules/projects/queries/increment-project-usage";
import type { PostRequestBody } from "../schema";
import type { ChatTurnContext } from "./context";
import { loadTurnMemory } from "./load-turn-memory";
import { pinTurnModel } from "./pin-turn-model";
import { resolveChatMode, resolveRequestedModel } from "./resolve-mode";
import type { TurnModel } from "./resolve-turn-model";
import { stripThoughtSignature } from "./thought-signature";
import type { TurnAbort } from "./turn-abort";
import { createTurnBudget } from "./turn-budget";
import { buildTurnHistory, findReplacedAnswerIds } from "./turn-history";
import { createTurnSettlement } from "./turn-lifecycle";
import { CHAT_TURN_MAX_DURATION_SECONDS } from "./turn-limit";
import { acceptTurnProject, pickTurnProject } from "./turn-project";
import { TurnRefusal } from "./turn-refusal";
import {
  isStoredUserMessage,
  resolveUserMessageCreatedAt,
} from "./turn-superseded";
import {
  assertAnswerableUserMessage,
  storeSubmittedMessage,
  type UserMessageRule,
  userMessageRow,
} from "./user-message-rule";

type ChatPart = ChatMessage["parts"][number];

/** Part types that `convertToModelMessages` turns into actual model content. */
const MODEL_CONTENT_PART_TYPES = new Set(["text", "reasoning", "file"]);

const isModelContentPart = (part: ChatPart): boolean =>
  MODEL_CONTENT_PART_TYPES.has(part.type) ||
  part.type === "dynamic-tool" ||
  part.type.startsWith("tool-");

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
 *  5. An answer made of a question card has no text and is still a whole
 *     answer: its reasoning is dropped like that of an answer with text.
 */
export function sanitizeHistory(messages: ChatMessage[]): ChatMessage[] {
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
    const hasAskedQuestions = withoutReasoning.some(
      (p) => getAskedQuestions(p) !== null
    );
    const parts =
      interrupted ||
      hasAskedQuestions ||
      withoutReasoning.some((p) => p.type === "text")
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
 * Whole seconds between the latest stored message other than the one being
 * sent and `now`; null when the chat has no other message. Read from the
 * history that is already loaded, for the `[chat-cache]` log.
 */
function getSecondsSincePreviousMessage(
  storedMessages: { id: string; createdAt: Date }[],
  currentMessageId: string,
  now: Date
): number | null {
  const previousTimes = storedMessages
    .filter((stored) => stored.id !== currentMessageId)
    .map((stored) => stored.createdAt.getTime());
  if (previousTimes.length === 0) {
    return null;
  }
  return Math.max(
    0,
    Math.round(
      (now.getTime() -
        previousTimes.reduce((latest, time) => Math.max(latest, time))) /
        1000
    )
  );
}

/**
 * Authorize and set up one chat turn of `userId`: verify ownership of the chat (read by
 * `resolveTurnModel`, not again here), pin the turn model, validate the
 * settings against it, load the project/balance, save a new chat (with
 * background title, its model and its project), persist the user message, create the
 * resumable stream id, and build the sanitized message history.
 *
 * `turn.userMessageRule` (default `insert_or_resend`, the website) is
 * described in `user-message-rule.ts`.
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
  userId: string,
  request: Request,
  turn: {
    turnAbort: TurnAbort;
    turnModel: TurnModel;
    userMessageRule?: UserMessageRule;
  }
): Promise<ChatTurnContext> {
  const {
    id,
    message,
    selectedChatModel: requestedChatModel,
    thinkingSetting: rawThinkingSetting,
    imageGenSetting: rawImageGenSetting,
    videoGenSetting: rawVideoGenSetting,
    selectedProjectId,
    projectId,
    webSearchEnabled = true,
  } = body;

  const userMessageRule = turn.userMessageRule ?? "insert_or_resend";
  const { existingChat } = turn.turnModel;
  if (existingChat && existingChat.userId !== userId) {
    throw new ChatSDKError("forbidden:chat");
  }
  if (userMessageRule === "existing_only") {
    if (!existingChat) {
      throw new TurnRefusal("not_found:chat", "chat_not_found");
    }
    // Before the pin and everything else the turn writes.
    assertAnswerableUserMessage(
      await getMessageOutlineByChatId({ chatId: id }),
      message.id
    );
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

  const projectCandidate = pickTurnProject({
    existingChat,
    projectId,
    selectedProjectId,
  });

  const readTurnProject = async () =>
    projectCandidate
      ? acceptTurnProject({
          project: await getProjectById({ id: projectCandidate.projectId }),
          source: projectCandidate.source,
          userId,
        })
      : null;
  const turnProjectRead = readTurnProject();

  // Runs beside everything below; never rejects.
  const turnMemory = loadTurnMemory({
    mode: resolveChatMode(model),
    userId,
    chatId: id,
    projectId: turnProjectRead.then((project) =>
      projectCandidate?.source === "selected" ? null : (project?.id ?? null)
    ),
  });

  // Independent pre-stream reads in parallel.
  const [balanceCheck, turnProject] = await Promise.all([
    checkTurnBalance({
      userId,
      mode: resolveChatMode(model),
      estimatedCostUsd: getMediaCostEstimateUsd(model, videoGenSetting),
    }),
    turnProjectRead,
  ]);

  // A new chat is saved with a placeholder title; the AI title comes later.
  const newChatProjectId =
    projectCandidate?.source === "new_chat" ? turnProject?.id : undefined;
  const newChat = existingChat
    ? null
    : {
        id,
        userId,
        title: getPlaceholderTitle(message.parts),
        modelId: model,
        ...(newChatProjectId ? { projectId: newChatProjectId } : {}),
      };

  // API v1 `submit`: the insert decides whether there is a turn at all, so it
  // comes before every write and background job of the turn.
  let submittedAt: Date | undefined;
  if (userMessageRule === "insert_only") {
    submittedAt = new Date();
    await storeSubmittedMessage({
      newChat,
      row: userMessageRow(id, message, submittedAt),
    });
  }

  // Files and their tool belong to a chat of a project, not to a project
  // picked for one turn, and only to text chats. Read while the turn's own
  // writes run; never rejects.
  const fileProjectId =
    projectCandidate?.source !== "selected" && resolveChatMode(model) === "text"
      ? turnProject?.id
      : undefined;
  const projectFiles = fileProjectId
    ? loadProjectFilesContext({
        projectId: fileProjectId,
        userId,
        hasTools: !toolsDisabled,
        runAfterResponse: (work) => after(() => work),
      })
    : undefined;

  // Read while the turn's own writes run; never rejects.
  const turnIntegrations =
    !toolsDisabled && resolveChatMode(model) === "text"
      ? readEnabledIntegrations(userId).then((enabledProviders) =>
          listTurnIntegrations({ userId, enabledProviders })
        )
      : undefined;

  // Read while the turn's own writes run; never rejects.
  const questionsFlag =
    !toolsDisabled && resolveChatMode(model) === "text"
      ? readChatQuestionsFlag(userId)
      : undefined;

  // Read while the turn's own writes run; never rejects.
  const chatSearchAccess =
    !toolsDisabled && resolveChatMode(model) === "text"
      ? readChatSearchAccess(userId)
      : undefined;

  // Read while the turn's own writes run; never rejects.
  const thoughtTitlesFlag = hasClaudeThoughtTitles(model)
    ? readClaudeThoughtTitlesFlag(userId)
    : undefined;

  if (newChat) {
    if (userMessageRule !== "insert_only") {
      await saveChat(newChat);
    }

    after(async () => {
      try {
        const aiTitle = await generateTitleFromUserMessage({ message });
        await updateChatTitle({
          chatId: id,
          title: aiTitle,
          placeholderTitle: newChat.title,
        });
      } catch (error) {
        // Never the error itself: an AI SDK call error carries the user's message.
        console.error("Background title generation failed:", {
          chatId: id,
          ...describeErrorSafely(error),
        });
      }
    });
  }

  const { longitude, latitude, city, country } = geolocation(request);
  const requestHints: RequestHints = { longitude, latitude, city, country };

  // Independent data-prep writes/reads in parallel.
  const streamId = generateUUID();
  const newMessageCreatedAt = submittedAt ?? new Date();
  const historyRead = getMessagesByChatId({ id });
  const registerStream = () =>
    createStreamId({
      streamId,
      chatId: id,
      createdAt: newMessageCreatedAt,
    });
  const [messagesFromDb] = await Promise.all([
    historyRead,
    userMessageRule === "insert_or_resend"
      ? saveMessages({
          messages: [userMessageRow(id, message, newMessageCreatedAt)],
        })
      : undefined,
    // Checked again on the history: the message may have gone or been followed
    // since. A refused regenerate must not become the chat's latest stream.
    userMessageRule === "existing_only"
      ? historyRead.then((stored) => {
          assertAnswerableUserMessage(stored, message.id);
          return registerStream();
        })
      : registerStream(),
  ]);

  // Regenerate re-sends a stored user message (the insert above is then a
  // no-op), so its stored timestamp, not the new one, identifies it.
  const userMessageCreatedAt = resolveUserMessageCreatedAt(
    messagesFromDb,
    message.id,
    newMessageCreatedAt
  );

  // No memory pass for a turn refused for lack of balance. A project picked
  // for one turn owns neither the chat nor this text, and a new chat whose
  // project was refused is not a chat without a project: neither goes to the
  // account memory.
  const isProjectRefused =
    projectCandidate?.source === "new_chat" && !turnProject;
  if (
    resolveChatMode(model) === "text" &&
    balanceCheck.isSufficient &&
    projectCandidate?.source !== "selected" &&
    !isProjectRefused
  ) {
    scheduleMessageMemoryPass({
      userId,
      chatId: id,
      projectId: existingChat
        ? existingChat.projectId
        : (turnProject?.id ?? null),
      messageAt: userMessageCreatedAt,
    });
  }

  // A regenerate (the message was stored before this request) replaces the
  // answer it had, so that one is neither history nor an edit base.
  const isResend = isStoredUserMessage(
    userMessageCreatedAt,
    newMessageCreatedAt
  );

  const secondsSincePreviousTurn = getSecondsSincePreviousMessage(
    messagesFromDb,
    message.id,
    newMessageCreatedAt
  );

  const uiMessages = await applyActionOutcomes(
    sanitizeHistory(
      buildTurnHistory(convertToUIMessages(messagesFromDb), message, isResend)
    ),
    userId
  );

  // Fire-and-forget usage increment for the active project, once per turn that
  // reaches the inference path.
  if (turnProject) {
    const projectIdToIncrement = turnProject.id;
    after(async () => {
      try {
        await incrementProjectUsage({ id: projectIdToIncrement, userId });
      } catch (error) {
        console.error("Background project usage increment failed:", error);
      }
    });
  }

  const [
    files,
    memory,
    integrations,
    canAskQuestions,
    isThoughtTitlesEnabled,
    searchAccess,
  ] = await Promise.all([
    projectFiles,
    turnMemory,
    turnIntegrations,
    questionsFlag,
    thoughtTitlesFlag,
    chatSearchAccess,
  ]);
  // The chat's own project, never one picked for this turn alone.
  const chatSearch = searchAccess && {
    ...searchAccess,
    projectId: existingChat
      ? existingChat.projectId
      : (newChatProjectId ?? null),
  };
  const projectContext: ProjectContextInput | null = turnProject
    ? {
        name: turnProject.name,
        contextEntries: turnProject.contextEntries,
        ...(files ? { files } : {}),
      }
    : null;

  const imageUsageAccumulator = createImageUsageAccumulator();
  const turnBudget =
    resolveChatMode(model) === "text"
      ? createTurnBudget({
          userId,
          chatId: id,
          // Not the turn id: that one comes from the client and may repeat.
          claimId: streamId,
          ttlMs: CHAT_TURN_MAX_DURATION_SECONDS * 1000,
          readImageSpendUsd: () => imageUsageAccumulator.totalCost,
        })
      : undefined;

  return {
    userId,
    chatId: id,
    streamId,
    message,
    userMessageCreatedAt,
    secondsSincePreviousTurn,
    isResend,
    replacedAnswerIds: findReplacedAnswerIds(
      messagesFromDb,
      message.id,
      isResend
    ),
    turnId: body.turnId ?? message.id,
    uiMessages,
    model,
    thinkingSetting,
    imageGenSetting,
    videoGenSetting,
    // The browser's last generation is the picture being replaced.
    previousGenerationId: isResend ? undefined : body.previousGenerationId,
    webSearchEnabled,
    stepLimit,
    requestHints,
    projectContext,
    memory,
    fileProjectId,
    integrations,
    canAskQuestions,
    chatSearch,
    isThoughtTitlesEnabled,
    imageUsageAccumulator,
    turnBudget,
    lastUsage: {},
    balanceCheck,
    turnAbort: turn.turnAbort,
    turnSettlement: createTurnSettlement(),
  };
}
