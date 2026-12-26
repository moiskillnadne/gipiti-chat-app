/**
 * Office documents of a chat, which providers cannot read as files: each is
 * downloaded, parsed in the guarded worker and put into the prompt as text.
 */

import "server-only";

import { DocumentParseError } from "@/server/modules/document-parser/parse-in-worker";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";
import type { ChatMessage } from "../types";
import type { DocumentTextCache } from "./document-text-cache";

/** For all the documents of a turn: downloads, waiting and parsing. */
const DOCUMENTS_DEADLINE_MS = 30_000;

/** Shorter than for a project file: other people's turns wait for the same parser. */
export const CHAT_PARSE_TIMEOUT_MS = 10_000;

/** Parse failures that say nothing about the document: never remembered. */
const TRANSIENT_REASONS: ReadonlySet<string> = new Set([
  "aborted",
  "memory",
  "exit",
  "worker",
  "ParserLoadError",
]);

type ChatMessagePart = ChatMessage["parts"][number];

type DocumentFilePart = {
  type: "file";
  mediaType: string;
  url: string;
  filename?: string;
  name?: string;
};

/** How one kind of document is read and shown to the model. */
export type DocumentReader = {
  /** For the log: `DOCX`. */
  name: string;
  isMediaType: (mediaType: string) => boolean;
  fallbackFilename: string;
  cache: DocumentTextCache;
  extract: (buffer: Buffer, signal: AbortSignal) => Promise<string>;
  /** The model's text for a document that was read. */
  describe: (text: string, label: string) => string;
};

type DocumentReading =
  | { kind: "text"; text: string }
  | { kind: "empty" }
  | { kind: "unreadable" };

type RunInTurn = <Result>(task: () => Promise<Result>) => Promise<Result>;

/**
 * Tasks one after another, whether or not the one before failed. A turn parses
 * this way, so that a long history never fills the queue ahead of other users.
 */
const createChain = (): RunInTurn => {
  let previous: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = previous.then(task);
    previous = result.catch(() => {
      // The caller of this task gets the failure.
    });
    return result;
  };
};

type ReadContext = {
  /** Stops the download and the parsing: the deadline or the user's stop. */
  signal: AbortSignal;
  /** The user's stop alone. */
  abortSignal?: AbortSignal;
  /** The turn's one parse at a time. */
  runInTurn: RunInTurn;
};

const readDocument = async (
  url: string,
  { name, cache, extract }: DocumentReader,
  { signal, abortSignal, runInTurn }: ReadContext
): Promise<DocumentReading> => {
  const cached = cache.get(url);
  if (cached) {
    return cached;
  }
  try {
    // `url` comes from the client: the fetch policy only downloads from the
    // app's Blob store, within a size cap and a timeout.
    const buffer = Buffer.from(await fetchAttachmentBytes(url, { signal }));
    // An empty blob is not a broken document: the upload stored a 0-byte file
    // (now refused there, GIPITI-264). Old chats still hold such attachments,
    // and the history is extracted again on every turn, so say what it is
    // instead of logging a zip error with a stack each time.
    if (buffer.byteLength === 0) {
      console.warn(`Skipping empty ${name} attachment`, url);
      return { kind: "empty" };
    }
    const text = await runInTurn(() => extract(buffer, signal));
    cache.rememberText(url, text);
    return { kind: "text", text };
  } catch (error) {
    const isParseError = error instanceof DocumentParseError;
    if (isParseError && !TRANSIENT_REASONS.has(error.reason)) {
      cache.rememberUnreadable(url);
    }
    // A stopped turn is not a failure of the document.
    if (!abortSignal?.aborted) {
      console.error(
        `Failed to extract ${name}`,
        url,
        isParseError ? error.reason : error
      );
    }
    return { kind: "unreadable" };
  }
};

const toModelText = (
  reading: DocumentReading,
  reader: DocumentReader,
  label: string
): string => {
  if (reading.kind === "text") {
    return reader.describe(reading.text, label);
  }
  if (reading.kind === "empty") {
    return `[Файл "${label}" пустой: в нём нет данных.]`;
  }
  return `[Не удалось прочитать файл "${label}".]`;
};

/**
 * Replace every file part a reader takes with a text part holding the
 * document's content. Operates on the model-facing message copy only — the
 * persisted user message keeps its file part so the UI still renders the
 * attachment chip. Other file parts are left untouched. Never throws: a
 * document not read in time gets the unreadable note.
 */
export async function attachDocumentsForModel(
  messages: ChatMessage[],
  readers: DocumentReader[],
  { abortSignal }: { abortSignal?: AbortSignal } = {}
): Promise<ChatMessage[]> {
  const readerOf = (part: ChatMessagePart): DocumentReader | undefined =>
    part.type === "file"
      ? readers.find((reader) => reader.isMediaType(part.mediaType))
      : undefined;
  if (!messages.some((message) => message.parts.some(readerOf))) {
    return messages;
  }
  const deadline = AbortSignal.timeout(DOCUMENTS_DEADLINE_MS);
  const signal = abortSignal
    ? AbortSignal.any([deadline, abortSignal])
    : deadline;
  // One read for a URL attached twice. Not shared between calls: each has its
  // own signal.
  const readings = new Map<string, Promise<DocumentReading>>();
  const context: ReadContext = {
    signal,
    abortSignal,
    runInTurn: createChain(),
  };
  const readOnce = (
    url: string,
    reader: DocumentReader
  ): Promise<DocumentReading> => {
    const reading = readings.get(url) ?? readDocument(url, reader, context);
    readings.set(url, reading);
    return reading;
  };

  return await Promise.all(
    messages.map(async (message) => {
      if (!message.parts.some(readerOf)) {
        return message;
      }

      const parts: ChatMessagePart[] = [];
      for (const part of message.parts) {
        const reader = readerOf(part);
        if (reader) {
          const file = part as DocumentFilePart;
          const label = file.filename ?? file.name ?? reader.fallbackFilename;
          const text = toModelText(
            await readOnce(file.url, reader),
            reader,
            label
          );
          parts.push({ type: "text", text });
        } else {
          parts.push(part);
        }
      }

      return { ...message, parts };
    })
  );
}
