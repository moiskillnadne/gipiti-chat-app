import "server-only";

import {
  DocumentParseError,
  parseInWorker,
} from "@/server/modules/document-parser/parse-in-worker";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";
import type { ChatMessage } from "../types";
import { DOCX_MIME_TYPE } from "./docx-mime-type";
import {
  getDocxReading,
  rememberDocxText,
  rememberUnreadableDocx,
} from "./docx-text-cache";

/** Cap the injected text so a huge document can't blow up the token budget. */
const MAX_EXTRACTED_CHARS = 200_000;

/** For all the documents of a turn: downloads, waiting and parsing. */
const DOCUMENTS_DEADLINE_MS = 30_000;

/** Shorter than for a project file: other people's turns wait for the same parser. */
const CHAT_PARSE_TIMEOUT_MS = 10_000;

/** Parse failures that say nothing about the document: never remembered. */
const TRANSIENT_REASONS: ReadonlySet<string> = new Set([
  "aborted",
  "memory",
  "exit",
  "worker",
  "ParserLoadError",
]);

type ChatMessagePart = ChatMessage["parts"][number];

type DocxFilePart = {
  type: "file";
  mediaType: string;
  url: string;
  filename?: string;
  name?: string;
};

const isDocxFilePart = (
  part: ChatMessagePart
): part is ChatMessagePart & DocxFilePart =>
  part.type === "file" &&
  (part as { mediaType?: string }).mediaType === DOCX_MIME_TYPE;

const labelOf = (part: DocxFilePart): string =>
  part.filename ?? part.name ?? "документ.docx";

/**
 * Extract a .docx buffer into structured HTML the model can read. mammoth keeps
 * headings, lists, tables and bold/italic as HTML tags; embedded images are
 * dropped to a placeholder so they don't bloat the prompt with base64. Output is
 * length-capped. Parsed in the guarded worker: rejects with
 * `DocumentParseError`.
 */
export async function extractDocxText(
  buffer: Buffer,
  signal: AbortSignal = new AbortController().signal
): Promise<string> {
  const html = await parseInWorker({
    kind: "docx-html",
    bytes: buffer,
    maxChars: MAX_EXTRACTED_CHARS,
    priority: "turn",
    signal,
    timeoutMs: CHAT_PARSE_TIMEOUT_MS,
  });
  if (html.length > MAX_EXTRACTED_CHARS) {
    return `${html.slice(0, MAX_EXTRACTED_CHARS)}\n\n[документ обрезан: текст слишком длинный]`;
  }
  return html;
}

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
  { signal, abortSignal, runInTurn }: ReadContext
): Promise<DocumentReading> => {
  const cached = getDocxReading(url);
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
      console.warn("Skipping empty DOCX attachment", url);
      return { kind: "empty" };
    }
    const text = await runInTurn(() => extractDocxText(buffer, signal));
    rememberDocxText(url, text);
    return { kind: "text", text };
  } catch (error) {
    const isParseError = error instanceof DocumentParseError;
    if (isParseError && !TRANSIENT_REASONS.has(error.reason)) {
      rememberUnreadableDocx(url);
    }
    // A stopped turn is not a failure of the document.
    if (!abortSignal?.aborted) {
      console.error(
        "Failed to extract DOCX",
        url,
        isParseError ? error.reason : error
      );
    }
    return { kind: "unreadable" };
  }
};

const toModelText = (reading: DocumentReading, label: string): string => {
  if (reading.kind === "text") {
    return `Содержимое документа "${label}":\n\n${reading.text}`;
  }
  if (reading.kind === "empty") {
    return `[Файл "${label}" пустой: в нём нет данных.]`;
  }
  return `[Не удалось прочитать файл "${label}".]`;
};

/**
 * Replace every .docx file part with a text part holding the document's
 * extracted content, so the model can read Word files (LLM providers can't read
 * .docx natively the way they read PDFs). Operates on the model-facing message
 * copy only — the persisted user message keeps its file part so the UI still
 * renders the attachment chip. Image/PDF file parts are left untouched.
 * Never throws: a document not read in time gets the unreadable note.
 */
export async function attachDocxContentForModel(
  messages: ChatMessage[],
  { abortSignal }: { abortSignal?: AbortSignal } = {}
): Promise<ChatMessage[]> {
  if (!messages.some((message) => message.parts.some(isDocxFilePart))) {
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
  const readOnce = (url: string): Promise<DocumentReading> => {
    const reading = readings.get(url) ?? readDocument(url, context);
    readings.set(url, reading);
    return reading;
  };

  return await Promise.all(
    messages.map(async (message) => {
      if (!message.parts.some(isDocxFilePart)) {
        return message;
      }

      const parts: ChatMessagePart[] = [];
      for (const part of message.parts) {
        if (isDocxFilePart(part)) {
          const text = toModelText(await readOnce(part.url), labelOf(part));
          parts.push({ type: "text", text });
        } else {
          parts.push(part);
        }
      }

      return { ...message, parts };
    })
  );
}
