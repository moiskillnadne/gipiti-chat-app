import type { UIMessageStreamWriter } from "ai";
import type {
  ImageGenSetting,
  ThinkingSetting,
  VideoGenSetting,
} from "@/lib/ai/models";
import type { ProjectContextInput, RequestHints } from "@/lib/ai/prompts";
import type { ImageGenerationUsageAccumulator } from "@/lib/ai/tools/generate-image";
import type { ChatMessage } from "@/lib/types";
import type { AppUsage } from "@/lib/usage";
import type { TurnBalanceCheck } from "@/server/modules/billing/turn-balance";
import type { TurnIntegration } from "@/server/modules/integrations/turn-integrations";
import type { AnswerMemory } from "@/server/modules/memory/load-answer-memory";
import type { MediaGenerationPart } from "./media-part";
import type { TurnAbort } from "./turn-abort";
import type { TurnBudget } from "./turn-budget";
import type { TurnOutcome, TurnSettlement } from "./turn-lifecycle";

/**
 * Writer handed to createUIMessageStream's execute callback. Intentionally the
 * loose (default-generic) writer: the route does not parametrize the stream
 * with ChatMessage, so data parts (e.g. the imageGenerationFinish payload with
 * its extra documentId) are written permissively, matching prior behavior.
 */
export type StreamWriter = UIMessageStreamWriter;

/**
 * Everything a mode handler needs to run one chat turn. Assembled by
 * prepareChatTurn after persistence, and history sanitization.
 */
export type ChatTurnContext = {
  userId: string;
  chatId: string;
  streamId: string;
  message: ChatMessage;
  /** `createdAt` stored with the user message; tells if the turn was superseded. */
  userMessageCreatedAt: Date;
  /**
   * Seconds between the chat's previous stored message and this turn's user
   * message; null for the chat's first turn. Only logged (`[chat-cache]`).
   */
  secondsSincePreviousTurn?: number | null;
  /**
   * The user message was stored before this request: a regenerate. An edit
   * deletes the message and re-sends it as a new one, so it is not a re-send.
   */
  isResend?: boolean;
  /**
   * The answers a re-sent message had when the turn started: the only ones this
   * turn may remove, once its own answer is saved.
   */
  replacedAnswerIds?: string[];
  /** Identifies this turn for the stop signal: body `turnId`, else `message.id`. */
  turnId: string;
  uiMessages: ChatMessage[];
  model: string;
  thinkingSetting: ThinkingSetting | undefined;
  imageGenSetting: ImageGenSetting | undefined;
  videoGenSetting: VideoGenSetting | undefined;
  previousGenerationId?: string;
  webSearchEnabled: boolean;
  /** Multi-step inference cap; drives stopWhen + the validator's log context. */
  stepLimit: number;
  requestHints: RequestHints;
  projectContext: ProjectContextInput | null;
  /** The facts this turn answers with; only a text turn with memory on. */
  memory?: AnswerMemory | null;
  /**
   * The project of a text chat that belongs to one: its files can be read with
   * `readProjectFile`. Absent for every other chat.
   */
  fileProjectId?: string;
  /**
   * The turn may show a question card (`askUser`): the account's flag, read for
   * a text turn whose model calls tools.
   */
  canAskQuestions?: boolean;
  /**
   * The turn has the tools of the search across past chats: a text turn of a
   * tool-calling model with the account's flag on.
   */
  chatSearch?: {
    /** The user's own switch: off, the tools only refuse. */
    isEnabledBySetting: boolean;
    /** The project the chat is bound to; only its chats are read. */
    projectId: string | null;
  };
  /**
   * The turn asks Claude for titles of its thoughts: the account's flag, read
   * only for a model that has them.
   */
  isThoughtTitlesEnabled?: boolean;
  /** Services the user connected (text turns); absent or empty: none. */
  integrations?: readonly TurnIntegration[];
  imageUsageAccumulator: ImageGenerationUsageAccumulator;
  /** Text turns: keeps the cost near the balance. Absent: no limit. */
  turnBudget?: TurnBudget;
  /** The balance cut the answer short; set by the text handler's `onEnd`. */
  isAnswerCutByBalance?: boolean;
  /**
   * Mutable sink for the merged usage record. Only the text handler sets it;
   * the stream's onEnd reads it to persist the chat's last context (image
   * and video turns intentionally leave it unset, matching prior behavior).
   */
  lastUsage: { value?: AppUsage };
  /** The user's balance against the minimum this turn's mode requires. */
  balanceCheck: TurnBalanceCheck;
  /**
   * Stop control for the turn: `turnAbort.signal` aborts the provider request;
   * `turnAbort.requestAbort()` is the entry point for a user stop (it waits
   * for running tool calls to finish first).
   */
  turnAbort: TurnAbort;
  /**
   * Resolved by the handler on every terminal path, once the turn is billed.
   * The route awaits it (text turns) before persisting the assistant message,
   * because a disconnect cancels the response before `onAbort` runs.
   */
  turnSettlement: TurnSettlement;
  /**
   * How the turn ended; set by the handler (the text handler, or an image/video
   * handler: `aborted` when the stop cut the provider call, `completed` on its
   * other terminal paths) or by the route for a skipped turn.
   */
  turnOutcome?: TurnOutcome;
  /** The text handler's silence record, read by the route for the end log. */
  silenceStats?: {
    readonly longestSilenceMs: number;
    readonly wouldStall: boolean;
    readonly mode: "enforce" | "observe";
  };
  /**
   * The last `data-mediaGeneration` part an image/video handler wrote. Without
   * a resumable stream a stop or disconnect cancels the response while the
   * handler is still finishing, so the message snapshot can lag behind it;
   * persisting prefers this part so the card matches what was saved and charged.
   */
  finalMediaPart?: MediaGenerationPart;
};

/** A mode handler: runs inference for one turn, writing to the UI stream. */
export type StreamHandler = (
  ctx: ChatTurnContext,
  writer: StreamWriter
) => Promise<void>;
