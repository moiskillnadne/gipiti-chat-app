import type { InferUITool, UIMessage } from "ai";
import { z } from "zod";
import type { Prompt } from "@/server/db/schema";
import type { askUser } from "./ai/tools/ask-user";
import type { calculator } from "./ai/tools/calculator";
import type { extractUrl } from "./ai/tools/extract-url";
import type { generateCsvTool } from "./ai/tools/generate-csv";
import type { generateDocxTool } from "./ai/tools/generate-docx";
import type { generateImageTool } from "./ai/tools/generate-image";
import type { generateMarkdownTool } from "./ai/tools/generate-markdown";
import type { generatePdfTool } from "./ai/tools/generate-pdf";
import type { generatePptxTool } from "./ai/tools/generate-pptx";
import type { generateTxtTool } from "./ai/tools/generate-txt";
import type { IntegrationToolSet } from "./ai/tools/integration-tools";
import type { readChat } from "./ai/tools/read-chat";
import type { readProjectFile } from "./ai/tools/read-project-file";
import type { searchChats } from "./ai/tools/search-chats";
import type { webSearch } from "./ai/tools/web-search";
import type { AppUsage } from "./usage";

export type DataPart = { type: "append-message"; message: string };

export type PromptsResponse = {
  prompts: Prompt[];
  favoriteIds: string[];
};

export const messageMetadataSchema = z.object({
  createdAt: z.string(),
  modelId: z.string().optional(),
});

export type MessageMetadata = z.infer<typeof messageMetadataSchema>;

type askUserTool = InferUITool<typeof askUser>;
type calculatorTool = InferUITool<typeof calculator>;
type webSearchTool = InferUITool<ReturnType<typeof webSearch>>;
type extractUrlTool = InferUITool<ReturnType<typeof extractUrl>>;
type readProjectFileTool = InferUITool<ReturnType<typeof readProjectFile>>;
type searchChatsTool = InferUITool<ReturnType<typeof searchChats>>;
type readChatTool = InferUITool<ReturnType<typeof readChat>>;
type generateImageToolType = InferUITool<ReturnType<typeof generateImageTool>>;
type generatePdfToolType = InferUITool<ReturnType<typeof generatePdfTool>>;
type generateDocxToolType = InferUITool<ReturnType<typeof generateDocxTool>>;
type generateMarkdownToolType = InferUITool<
  ReturnType<typeof generateMarkdownTool>
>;
type generateTxtToolType = InferUITool<ReturnType<typeof generateTxtTool>>;
type generateCsvToolType = InferUITool<ReturnType<typeof generateCsvTool>>;
type generatePptxToolType = InferUITool<ReturnType<typeof generatePptxTool>>;
type findIntegrationToolsTool = InferUITool<
  IntegrationToolSet["findIntegrationTools"]
>;
type callIntegrationToolTool = InferUITool<
  IntegrationToolSet["callIntegrationTool"]
>;

export type ChatTools = {
  calculator: calculatorTool;
  webSearch: webSearchTool;
  extractUrl: extractUrlTool;
  generateImage: generateImageToolType;
  generatePdf: generatePdfToolType;
  generateDocx: generateDocxToolType;
  generateMarkdown: generateMarkdownToolType;
  generateTxt: generateTxtToolType;
  generateCsv: generateCsvToolType;
  generatePptx: generatePptxToolType;
  readProjectFile: readProjectFileTool;
  findIntegrationTools: findIntegrationToolsTool;
  callIntegrationTool: callIntegrationToolTool;
  askUser: askUserTool;
  searchChats: searchChatsTool;
  readChat: readChatTool;
};

/**
 * What happened to a turn the client reconnected to (see the stream route), and
 * what the client may do:
 *  - `not_stored`: the message was never saved, safe to send again;
 *  - `pending`: the turn may still be running, wait and ask again;
 *  - `finished`: take the answer (`appendMessage` parts follow);
 *  - `abandoned`: the turn is over without an answer, a retry is safe;
 *  - `outdated`: the chat moved on (another tab sent a later message): reload
 *    the chat, never retry.
 */
export type ResumeState =
  | "not_stored"
  | "pending"
  | "finished"
  | "abandoned"
  | "outdated";

/** The balance is over (`empty`) or cut the answer short (`cut`). */
export type BalanceNotice = {
  kind: "empty" | "cut";
  /** Confirming the email would add a bonus. */
  isEmailBonusOffered: boolean;
};

export type CustomUIDataTypes = {
  /**
   * Stored beside the notice's text, which is what the website shows; API v1
   * answers this part in place of the text.
   */
  balanceNotice: BalanceNotice;
  appendMessage: string;
  /**
   * Keep-alive tick (transient): the server time in ms. Carries nothing the
   * client needs; it only keeps an idle connection open.
   */
  keepalive: number;
  /**
   * Answer of `GET /api/chat/[id]/stream?afterMessageId=` when there is no live
   * stream to resume (transient). `finished` is followed by one
   * `appendMessage` part per assistant message.
   */
  resumeState: { state: ResumeState };
  usage: AppUsage;
  modelId: string;
  /** Identifies the running turn (transient); what the Stop button names. */
  turnId: string;
  /** Marks an assistant message the user stopped mid-generation. */
  interrupted: { reason: TurnStopReason };
  imageGenerationFinish: {
    responseId: string;
    imageUrl: string;
    userPrompt: string;
    usageMetadata: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      thoughtsTokenCount?: number;
      totalTokenCount?: number;
    };
  };
  videoGenerationFinish: {
    responseId: string;
    videoUrl: string;
    userPrompt: string;
    durationSeconds: number;
  };
  mediaGeneration: {
    documentId: string;
    mediaType: "image" | "video";
    status: "generating" | "done" | "error" | "stopped";
    prompt: string;
    modelId: string;
    url?: string;
    durationSeconds?: number;
    errorMessage?: string;
    /** Provider generation id (image) — drives multi-turn image editing. */
    generationId?: string;
    /** Chosen format as a "W:H" token — sizes the preview card shape. */
    aspectRatio?: string;
  };
};

/** Why a text turn was cut off: the user, the function time limit, or a stalled model. */
export type TurnStopReason = "user" | "time_limit" | "stalled";

export type ChatMessage = UIMessage<
  MessageMetadata,
  CustomUIDataTypes,
  ChatTools
>;

export type Attachment = {
  /** The user's original file name (not the blob pathname). */
  name: string;
  url: string;
  contentType: string;
  /** Original file size in bytes. */
  size?: number;
};

// Direct image generation message parts (for standalone image models)
export type ImageGeneratingPart = {
  type: "image-generating";
  prompt: string;
};

export type ImageResultPart = {
  type: "image-result";
  imageUrl: string;
  responseId: string;
  prompt: string;
};

export type ImageMetadataPart = {
  type: "image-metadata";
  responseId: string;
};

export type DirectImagePart =
  | ImageGeneratingPart
  | ImageResultPart
  | ImageMetadataPart;

// Payment Intent types
export type PaymentStatus =
  | "pending"
  | "processing"
  | "verifying"
  | "activating"
  | "succeeded"
  | "failed"
  | "expired";

export type PaymentIntentResponse = {
  sessionId: string;
  expiresAt: string;
};

export type PaymentStatusResponse = {
  status: PaymentStatus;
  /** Indicates if the payment intent has any activity (webhook received or status changed from pending) */
  hasActivity?: boolean;
  subscription?: {
    id: string;
    planName: string;
    status: string;
  };
  /** Present when a top-up intent succeeded — lets the success screen show the new balance without an extra fetch. */
  topup?: {
    amountMinor: number;
    currencyCode: string;
    balanceTotalMinor: number;
    balanceTopupMinor: number;
  };
  failureReason?: string;
};

export type TopupIntentResponse = {
  sessionId: string;
  expiresAt: string;
  amountMajor: number;
};
