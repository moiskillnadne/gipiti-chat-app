/**
 * The turn's stream as API v1 answers it: the website's balance notice (a text,
 * in the live stream or in a stored message of a resume) becomes a
 * `data-balanceNotice` part. The stream the server produces and stores is the
 * website's own, so either client can resume a turn the other one started.
 */
import { BALANCE_CUT_NOTICE_PART_ID } from "@/app/(chat)/api/chat/_lib/balance-cut-notice";
import {
  readCurrentCutNotice,
  replaceBalanceNotice,
  toBalanceNoticePart,
} from "@/server/api/v1/_mappers/message-balance-notice";

const EVENT_END = "\n\n";
const DATA_PREFIX = "data: ";

type Chunk = {
  type?: string;
  id?: string;
  delta?: string;
  data?: unknown;
};

type StoredMessage = {
  role: string;
  parts: unknown[];
  metadata?: { createdAt?: string; modelId?: string };
};

const toEvent = (chunk: unknown): string =>
  `${DATA_PREFIX}${JSON.stringify(chunk)}${EVENT_END}`;

/** A whole stored message of `data-appendMessage`, with its notice replaced. */
const rewriteMessage = (json: string): string => {
  const message = JSON.parse(json) as StoredMessage;
  const parts = replaceBalanceNotice(message.parts, {
    role: message.role,
    modelId: message.metadata?.modelId ?? null,
    createdAt: new Date(message.metadata?.createdAt ?? Number.NaN),
  });

  return parts === message.parts ? json : JSON.stringify({ ...message, parts });
};

/** The event to send for `event`; an empty string sends nothing. */
const rewriteEvent = async (event: string): Promise<string> => {
  const isOfInterest =
    event.includes(BALANCE_CUT_NOTICE_PART_ID) ||
    event.includes("data-appendMessage");
  if (!(isOfInterest && event.startsWith(DATA_PREFIX))) {
    return event;
  }
  const chunk = JSON.parse(event.slice(DATA_PREFIX.length)) as Chunk;

  if (chunk.type === "data-appendMessage" && typeof chunk.data === "string") {
    return toEvent({ ...chunk, data: rewriteMessage(chunk.data) });
  }
  if (chunk.id !== BALANCE_CUT_NOTICE_PART_ID) {
    return event;
  }
  // The delta is the whole notice; its start and end carry nothing.
  if (chunk.type !== "text-delta") {
    return "";
  }
  const notice = await readCurrentCutNotice(chunk.delta);

  return toEvent(
    toBalanceNoticePart(notice ?? { kind: "cut", isEmailBonusOffered: false })
  );
};

export const toV1TurnStream = (
  stream: ReadableStream<string>
): ReadableStream<string> => {
  // A resumed stream may join events, or split one between two chunks.
  let pending = "";

  return stream.pipeThrough(
    new TransformStream<string, string>({
      async transform(text, controller) {
        const events = `${pending}${text}`.split(EVENT_END);
        pending = events.pop() ?? "";
        let output = "";
        for (const event of events) {
          output += await rewriteEvent(`${event}${EVENT_END}`);
        }
        if (output) {
          controller.enqueue(output);
        }
      },
      flush(controller) {
        if (pending) {
          controller.enqueue(pending);
        }
      },
    })
  );
};
