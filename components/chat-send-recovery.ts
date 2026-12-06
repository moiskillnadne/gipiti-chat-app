import type { ChatErrorKind } from "@/components/chat-error-view";
import type { Attachment, ChatMessage } from "@/lib/types";

/** A user message as the composer builds it: the id is made when it is tracked. */
export type OutgoingMessage = Omit<ChatMessage, "id"> & { id?: string };

type MessagePart = OutgoingMessage["parts"][number];

/** A send that came from the composer (or `?query=`) and has no server answer yet. */
export type PendingSubmission = {
  messageId: string;
  text: string;
  attachments: Attachment[];
  /** The chat had no messages when the user sent this one. */
  wasChatEmpty: boolean;
};

export type SendRecoveryInput = {
  errorKind: ChatErrorKind;
  hasStreamStarted: boolean;
  /**
   * HTTP status the chat POST was answered with, null when no response
   * arrived (a failed fetch, including the browser being offline).
   */
  responseStatus: number | null;
  /** Null for a regenerate, an edit re-send or a resumed stream. */
  pending: PendingSubmission | null;
  isComposerEmpty: boolean;
  /**
   * What the server said when asked whether it took the send. Undefined when it
   * was not asked (a response arrived, so there is nothing ambiguous).
   */
  serverCheck?: "not_stored" | "server_has_it";
};

export type SendRecoveryDecision =
  | { shouldUndo: false }
  | {
      shouldUndo: true;
      messageId: string;
      restore: { text: string; attachments: Attachment[] };
      /** The chat has no messages again: it must stay a "new chat". */
      isChatEmptyAgain: boolean;
    };

/**
 * The server took the turn (or may have): quota (chat and message already
 * saved) and anything after the stream began.
 */
const KINDS_WHERE_SERVER_TOOK_THE_TURN: ReadonlySet<ChatErrorKind> = new Set([
  "quota",
  "stream",
  "connection_lost",
]);

/** 4xx answers come from checks that run before the chat and message are saved. */
const isRefusedBeforeSave = (responseStatus: number | null): boolean =>
  responseStatus === null || (responseStatus >= 400 && responseStatus < 500);

/**
 * Decides whether a failed send is taken back in the UI. Pure: the component
 * applies the result. Only a new composer submit can be undone; a regenerate,
 * an edit re-send and a resumed stream never have `pending`.
 *
 * Undone only what provably happened before the save: no response at all, or
 * a 4xx other than quota. A 5xx may come after the save, and a resend would
 * then store a second user message and charge twice. A composer with new
 * typing is never touched, so the failed message stays visible instead of
 * being lost.
 *
 * The connection can drop before the response headers arrive while the server
 * is already working (about a second between the save and the response); that
 * looks like "no response". `shouldAskServer` says when to ask the server
 * (`serverCheck`): "not stored" takes the send back, "it has the turn" keeps it.
 */
export const decideSendRecovery = ({
  errorKind,
  hasStreamStarted,
  responseStatus,
  pending,
  isComposerEmpty,
  serverCheck,
}: SendRecoveryInput): SendRecoveryDecision => {
  if (
    serverCheck === "server_has_it" ||
    !pending ||
    hasStreamStarted ||
    !isComposerEmpty ||
    KINDS_WHERE_SERVER_TOOK_THE_TURN.has(errorKind) ||
    !isRefusedBeforeSave(responseStatus)
  ) {
    return { shouldUndo: false };
  }

  return {
    shouldUndo: true,
    messageId: pending.messageId,
    restore: { text: pending.text, attachments: pending.attachments },
    isChatEmptyAgain: pending.wasChatEmpty,
  };
};

export type ServerCheckInput = {
  errorKind: ChatErrorKind;
  hasStreamStarted: boolean;
  /** Null when no response arrived at all. */
  responseStatus: number | null;
  /** Role of the last message in the list. */
  lastMessageRole: string | undefined;
};

/**
 * A request that failed with no response at all, on a list that ends with the
 * user's message, may still have been taken by the server: a new send, a
 * regenerate, an edit re-send, a retry, whatever is in the composer. The caller
 * asks the server before it says anything; only "not stored" takes the send
 * back or offers a re-send.
 */
export const shouldAskServer = ({
  errorKind,
  hasStreamStarted,
  responseStatus,
  lastMessageRole,
}: ServerCheckInput): boolean =>
  errorKind === "network" &&
  !hasStreamStarted &&
  responseStatus === null &&
  lastMessageRole === "user";

/** The text of a message: its text parts joined. */
export const extractMessageText = (parts: MessagePart[]): string =>
  parts.map((part) => (part.type === "text" ? part.text : "")).join("");

type FilePartExtras = { name?: string; size?: number };

/** The composer's attachments behind the file parts of a message. */
export const extractAttachments = (parts: MessagePart[]): Attachment[] =>
  parts.flatMap((part) => {
    if (part.type !== "file") {
      return [];
    }
    const { name, size } = part as FilePartExtras;
    return [
      {
        name: part.filename ?? name ?? "",
        url: part.url,
        contentType: part.mediaType,
        ...(size !== undefined && { size }),
      },
    ];
  });

export const hasEmptyComposer = (
  input: string,
  attachments: Attachment[]
): boolean => !input && attachments.length === 0;
