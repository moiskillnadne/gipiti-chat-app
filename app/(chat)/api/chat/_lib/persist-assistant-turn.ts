import { ensureMessageHasTextPart } from "@/lib/ai/message-validator";
import { getTranslations } from "@/lib/i18n/translate";
import {
  finalizeInterruptedMessage,
  finalizeMediaGenerationParts,
} from "@/lib/messages/interrupted";
import type { ChatMessage, TurnStopReason } from "@/lib/types";
import {
  readCurrentCutNotice,
  toBalanceNoticePart,
} from "@/server/api/v1/_mappers/message-balance-notice";
import { db } from "@/server/db/connection";
import type { DBMessage } from "@/server/db/schema";
import { getMessageCreatedAt } from "@/server/modules/chat/queries/get-message-created-at";
import {
  insertMessages,
  saveMessages,
  touchProjectChats,
} from "@/server/modules/chat/queries/save-messages";
import { saveReplacingAnswers } from "@/server/modules/chat/queries/save-replacing-answers";
import { updateChatLastContextById } from "@/server/modules/chat/queries/update-chat-last-context-by-id";
import { keepOnlyLiveSources } from "@/server/modules/chat-search/lock-source-chats";
import { collectSourceChatIds } from "@/server/modules/chat-search/stored-sources";
import { queueUnsavedMessageBlobs } from "@/server/modules/uploads/queue-unsaved-message-blobs";
import type { ChatTurnContext } from "./context";
import { MEDIA_FILE_TYPES, type MediaGenerationPart } from "./media-part";
import { shouldReplaceAnswers } from "./replaced-answers";
import type { ChatMode } from "./resolve-mode";
import { isTurnSuperseded } from "./turn-superseded";

export type PersistAssistantTurnOptions = {
  /**
   * The user stopped the turn: a text answer is saved partial with the
   * interrupted mark, a media card that was still generating as `stopped`.
   */
  aborted: boolean;
  /** One timestamp for the whole turn, so messages keep their stream order. */
  finishedAt: Date;
  /** Why the turn was stopped; saved in the interrupted mark. Default `user`. */
  stopReason?: TurnStopReason;
};

/**
 * An answer can be saved long after its turn ended (it waits for a deferred
 * tool and for billing), by which time the user may have edited or retried the
 * message it answers: both delete it and what follows, then re-send it with a
 * new timestamp. A failed turn saves its partial answer seconds after the error
 * reached the browser, and a turn the browser lost keeps running on the server,
 * so any outcome can arrive late. Saving it then would resurrect a stale answer
 * after a reload and feed it to the model as history. A message sent after a
 * stop does not matter: the answer sorts before it. A plain regenerate keeps
 * the stored row, so it is not superseded. Looks up the turn's own user message
 * by id and chat. Fails open: if the check fails the answer is saved.
 *
 * The check and the save are not one transaction: a delete-and-resend can
 * still slip in between the read and the insert. That is one database round
 * trip, far smaller than the seconds-long window this check closes, so it is
 * accepted here.
 */
async function findSupersededState(
  ctx: ChatTurnContext
): Promise<{ isSuperseded: boolean; storedCreatedAt?: Date }> {
  try {
    const storedCreatedAt = await getMessageCreatedAt({
      id: ctx.message.id,
      chatId: ctx.chatId,
    });
    return {
      isSuperseded: isTurnSuperseded(ctx.userMessageCreatedAt, storedCreatedAt),
      storedCreatedAt,
    };
  } catch (err) {
    console.warn("[chat-turn] superseded check failed", ctx.chatId, err);
    return { isSuperseded: false };
  }
}

/**
 * One line per dropped answer, no message content. A stopped turn is routine;
 * a completed or errored one is a paid answer that was not saved, so it is a
 * warning to look at.
 */
function logDroppedAnswer(
  ctx: ChatTurnContext,
  aborted: boolean,
  storedCreatedAt: Date | undefined
): void {
  const outcome = aborted ? "aborted" : (ctx.turnOutcome ?? "completed");
  const details = {
    chatId: ctx.chatId,
    turnId: ctx.turnId,
    outcome,
    turnMessageCreatedAt: ctx.userMessageCreatedAt.toISOString(),
    storedCreatedAt: storedCreatedAt?.toISOString() ?? "missing",
  };
  if (aborted) {
    console.info("[chat-turn] stale answer dropped", details);
    return;
  }
  console.warn("[chat-turn] stale answer dropped", details);
}

/**
 * Put the handler's last media card into the message, replacing the snapshot's
 * version of the same card (or appending it when the snapshot lacks it). The
 * snapshot can lag behind the handler when the response was cancelled while the
 * handler was still saving and charging. A finished card also gets back its
 * `file` part when the snapshot lacks it: without a model-content part the
 * message would be dropped from the model's history.
 */
function withFinalMediaPart(
  message: ChatMessage,
  finalMediaPart: MediaGenerationPart | undefined
): ChatMessage {
  if (!finalMediaPart) {
    return message;
  }
  const isSnapshotCard = (part: ChatMessage["parts"][number]): boolean =>
    part.type === "data-mediaGeneration" && part.id === finalMediaPart.id;

  const cardParts: ChatMessage["parts"] = message.parts.some(isSnapshotCard)
    ? message.parts.map((part) =>
        isSnapshotCard(part) ? finalMediaPart : part
      )
    : [...message.parts, finalMediaPart];

  const { status, url, mediaType } = finalMediaPart.data;
  const hasFilePart = cardParts.some(
    (part) => part.type === "file" && part.url === url
  );
  if (status !== "done" || !url || hasFilePart) {
    return { ...message, parts: cardParts };
  }

  return {
    ...message,
    parts: [
      ...cardParts,
      { type: "file", mediaType: MEDIA_FILE_TYPES[mediaType], url },
    ],
  };
}

/**
 * Saves the rows. An answer that stores text of other chats is checked against
 * them in the same transaction: one of them may have been deleted meanwhile.
 */
async function saveRows(
  ctx: ChatTurnContext,
  rows: DBMessage[]
): Promise<void> {
  if (rows.every(({ parts }) => collectSourceChatIds(parts).length === 0)) {
    await saveMessages({ messages: rows });
    return;
  }
  await db.transaction(async (tx) => {
    const keptRows = await keepOnlyLiveSources(
      {
        userId: ctx.userId,
        chatId: ctx.chatId,
        rows,
        chatLock: "key share",
      },
      tx
    );
    await insertMessages(keptRows, tx);
  });
  await touchProjectChats(rows);
}

/**
 * Saves the turn's rows, removing the answers they replace. If that fails, they
 * are saved beside the old ones: two answers are better than losing one the
 * user paid for.
 */
async function saveAnswer(
  ctx: ChatTurnContext,
  rows: DBMessage[],
  replacedIds: string[]
): Promise<void> {
  if (replacedIds.length > 0) {
    try {
      await saveReplacingAnswers({
        chatId: ctx.chatId,
        questionId: ctx.message.id,
        messages: rows,
        replacedIds,
        ...(rows.some(
          ({ parts }) => collectSourceChatIds(parts).length > 0
        ) && {
          prepareRows: (tx) =>
            keepOnlyLiveSources(
              {
                userId: ctx.userId,
                chatId: ctx.chatId,
                rows,
                chatLock: "update",
              },
              tx
            ),
        }),
      });
      return;
    } catch {
      // Ids only: a database error carries the text of the messages.
      console.error("[chat-turn] the old answer was not replaced", {
        chatId: ctx.chatId,
        turnId: ctx.turnId,
        replacedIds,
      });
    }
  }
  await saveRows(ctx, rows);
}

/**
 * Stores, beside the text of the notice, that it is one: the website ignores
 * the part, and API v1 answers it in place of the text.
 */
async function markCutNotice(message: ChatMessage): Promise<ChatMessage> {
  const lastText = message.parts.findLast((part) => part.type === "text");
  const notice =
    message.role === "assistant" && lastText
      ? await readCurrentCutNotice(lastText.text)
      : null;

  return notice
    ? { ...message, parts: [...message.parts, toBalanceNoticePart(notice)] }
    : message;
}

/**
 * Stream-level onEnd: persist the assistant's messages and the chat's last
 * usage context. Text turns get text-part validation (a reasoning-only message
 * gets a synthesized fallback); image/video turns carry no message text since
 * their visible output lives in Documents. A stopped text turn is finalized as
 * interrupted instead: the partial text stays as-is, and no fallback text is
 * invented for it. A media turn takes its card from the handler's last write
 * (`ctx.finalMediaPart`) and never persists one that is still `generating`: it
 * becomes `stopped` if the turn was stopped, else `error`. The answer of a
 * regenerate replaces the old one in the same transaction, when
 * `shouldReplaceAnswers` allows it.
 */
export async function persistAssistantTurn(
  ctx: ChatTurnContext,
  messages: ChatMessage[],
  mode: ChatMode,
  { aborted, finishedAt, stopReason = "user" }: PersistAssistantTurnOptions
): Promise<void> {
  const shouldValidate = mode === "text";
  const interrupted = aborted && shouldValidate;

  // Billing already happened; only the stale message is dropped. A text turn
  // is checked for every outcome. A media turn only when stopped: a finished
  // image or video is paid for and stays in the chat. The resume state of the
  // old anchor then has no answer: a reconnecting client is told `pending`
  // while the turn may still run, then `abandoned` (or `outdated` once the
  // chat holds a later user message).
  const shouldCheckSuperseded = shouldValidate || aborted;
  if (shouldCheckSuperseded) {
    const { isSuperseded, storedCreatedAt } = await findSupersededState(ctx);
    if (isSuperseded) {
      logDroppedAnswer(ctx, aborted, storedCreatedAt);
      await queueUnsavedMessageBlobs({
        userId: ctx.userId,
        chatId: ctx.chatId,
        values: [messages, ctx.finalMediaPart],
      });
      return;
    }
  }

  const t = await getTranslations("chat");
  const validatedMessages = messages.map((message) => {
    if (message.role === "assistant" && interrupted) {
      return finalizeInterruptedMessage(message, stopReason);
    }
    if (message.role === "assistant" && shouldValidate) {
      return ensureMessageHasTextPart(message, {
        modelId: ctx.model,
        stepCount: messages.length,
        stepLimit: ctx.stepLimit,
        emptyAnswerFallback: t("errors.emptyAnswerFallback"),
        imageReadyFallback: t("errors.imageReadyFallback"),
      });
    }
    if (message.role === "assistant") {
      return finalizeMediaGenerationParts(
        withFinalMediaPart(message, ctx.finalMediaPart),
        aborted ? "stopped" : "error"
      );
    }
    return message;
  });

  const markedMessages = ctx.isAnswerCutByBalance
    ? await Promise.all(validatedMessages.map(markCutNotice))
    : validatedMessages;

  const rows = markedMessages.map((message) => ({
    id: message.id,
    role: message.role,
    parts: message.parts,
    createdAt: finishedAt,
    attachments: [],
    chatId: ctx.chatId,
    modelId: message.role === "assistant" ? ctx.model : null,
  }));
  // A text answer is judged before the fallback text is added, a media answer
  // with its final card.
  const replacedIds = shouldReplaceAnswers({
    turnOutcome: ctx.turnOutcome,
    stopReason,
    isCutByBalance: ctx.isAnswerCutByBalance ?? false,
    messages: shouldValidate ? messages : validatedMessages,
  })
    ? (ctx.replacedAnswerIds ?? [])
    : [];
  try {
    await saveAnswer(ctx, rows, replacedIds);
  } catch (error) {
    // The chat may have been deleted while the turn ran.
    await queueUnsavedMessageBlobs({
      userId: ctx.userId,
      chatId: ctx.chatId,
      values: rows,
      onlyIfChatIsGone: true,
    });
    throw error;
  }

  if (ctx.lastUsage.value) {
    try {
      await updateChatLastContextById({
        chatId: ctx.chatId,
        context: ctx.lastUsage.value,
      });
    } catch (err) {
      console.warn("Unable to persist last usage for chat", ctx.chatId, err);
    }
  }
}
