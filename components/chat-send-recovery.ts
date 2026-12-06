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
 * saved), a gateway error (raised while the model is called, after the save),
 * and anything after the stream began.
 */
const KINDS_WHERE_SERVER_TOOK_THE_TURN: ReadonlySet<ChatErrorKind> = new Set([
  "quota",
  "gateway_card",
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
 * Accepted ambiguity: the connection can drop before the response headers
 * arrive while the server is already working (about a second between the save
 * and the response); that looks like "no response" and is undone. A later
 * change will ask the server whether the message was stored.
 */
export const decideSendRecovery = ({
  errorKind,
  hasStreamStarted,
  responseStatus,
  pending,
  isComposerEmpty,
}: SendRecoveryInput): SendRecoveryDecision => {
  if (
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
