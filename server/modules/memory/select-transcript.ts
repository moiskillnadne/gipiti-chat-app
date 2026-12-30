import {
  ASSISTANT_MESSAGE_HEAD_CHARS,
  ASSISTANT_MESSAGE_TAIL_CHARS,
  CONTEXT_MESSAGE_COUNT,
  MAX_PASS_CHARS,
  MIN_NEW_USER_CHARS,
  USER_MESSAGE_HEAD_CHARS,
  USER_MESSAGE_MAX_CHARS,
  USER_MESSAGE_TAIL_CHARS,
} from "@/server/modules/memory/memory-config";
import { toUserWords } from "@/server/modules/memory/user-words";

export type TranscriptMessage = {
  id: string;
  role: string;
  /** The stored `parts` JSON, unchecked. */
  parts: unknown;
  createdAt: Date;
};

export type TranscriptLine = {
  /** The short id (`m1`..) the model quotes. */
  ref: string;
  messageId: string;
  role: "user" | "assistant";
  /** Already read by an earlier pass: never a source of facts. */
  isContext: boolean;
  /** The message text exactly as the model sees it. */
  text: string;
  fileNames: string[];
  createdAt: Date;
};

export type Transcript = {
  lines: TranscriptLine[];
  /** The newest message this pass covers; null when there is nothing new. */
  coveredThrough: Date | null;
  hasMore: boolean;
  /** Typed characters of the new user messages, card questions left out. */
  newUserChars: number;
  hasEnoughUserText: boolean;
};

export type SelectTranscriptInput = {
  messages: readonly TranscriptMessage[];
  processedThrough: Date | null;
  /** Messages before this moment are never read. */
  readFrom: Date | null;
};

type LineDraft = Omit<TranscriptLine, "ref" | "isContext"> & {
  typedLength: number;
  /** `typedLength` without the questions of a card. */
  ownLength: number;
};

const CUT_MARK = "\n[…]\n";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const shorten = (text: string, head: number, tail: number): string =>
  `${text.slice(0, head)}${CUT_MARK}${text.slice(-tail)}`;

const toShownText = (role: "user" | "assistant", text: string): string => {
  if (role === "user") {
    return text.length > USER_MESSAGE_MAX_CHARS
      ? shorten(text, USER_MESSAGE_HEAD_CHARS, USER_MESSAGE_TAIL_CHARS)
      : text;
  }
  const maxChars = ASSISTANT_MESSAGE_HEAD_CHARS + ASSISTANT_MESSAGE_TAIL_CHARS;
  return text.length > maxChars
    ? shorten(text, ASSISTANT_MESSAGE_HEAD_CHARS, ASSISTANT_MESSAGE_TAIL_CHARS)
    : text;
};

/**
 * Only `text` parts and the names of files are read. Tool, reasoning and data
 * parts may carry text of a web page or a document, which must not be able to
 * write itself into memory.
 */
const toLineDraft = (message: TranscriptMessage): LineDraft | null => {
  const { role } = message;
  if (role !== "user" && role !== "assistant") {
    return null;
  }
  const parts = Array.isArray(message.parts)
    ? message.parts.filter(isRecord)
    : [];
  const typed = parts
    .flatMap((part) =>
      part.type === "text" && typeof part.text === "string" ? [part.text] : []
    )
    .join("\n")
    .trim();
  const fileNames = parts.flatMap((part) => {
    const name = part.filename ?? part.name;
    return part.type === "file" && typeof name === "string" ? [name] : [];
  });
  if (typed === "" && fileNames.length === 0) {
    return null;
  }

  return {
    messageId: message.id,
    role,
    text: toShownText(role, typed),
    fileNames,
    createdAt: message.createdAt,
    typedLength: typed.length,
    ownLength: toUserWords(typed).length,
  };
};

const sizeOf = (draft: LineDraft): number =>
  draft.text.length + draft.fileNames.join("").length;

/** Messages with one timestamp stay together: the mark cannot split them. */
const groupByTime = (
  messages: readonly TranscriptMessage[]
): TranscriptMessage[][] => {
  const groups: TranscriptMessage[][] = [];
  for (const message of messages) {
    const last = groups.at(-1);
    if (last?.[0]?.createdAt.getTime() === message.createdAt.getTime()) {
      last.push(message);
    } else {
      groups.push([message]);
    }
  }
  return groups;
};

/** The lines of one extraction pass: what is new, after a little context. */
export const selectTranscript = ({
  messages,
  processedThrough,
  readFrom,
}: SelectTranscriptInput): Transcript => {
  const readable = messages
    .filter((message) => !readFrom || message.createdAt >= readFrom)
    .sort(
      (first, second) =>
        first.createdAt.getTime() - second.createdAt.getTime() ||
        first.id.localeCompare(second.id)
    );
  const isProcessed = (message: TranscriptMessage): boolean =>
    processedThrough !== null && message.createdAt <= processedThrough;

  const context = readable
    .filter(isProcessed)
    .flatMap((message) => toLineDraft(message) ?? [])
    .slice(-CONTEXT_MESSAGE_COUNT);
  const groups = groupByTime(
    readable.filter((message) => !isProcessed(message))
  );

  let usedChars = context.reduce((total, draft) => total + sizeOf(draft), 0);
  const fresh: LineDraft[] = [];
  let coveredThrough: Date | null = null;
  let coveredGroups = 0;
  for (const group of groups) {
    const drafts = group.flatMap((message) => toLineDraft(message) ?? []);
    const size = drafts.reduce((total, draft) => total + sizeOf(draft), 0);
    if (fresh.length > 0 && usedChars + size > MAX_PASS_CHARS) {
      break;
    }
    usedChars += size;
    fresh.push(...drafts);
    coveredThrough = group[0]?.createdAt ?? coveredThrough;
    coveredGroups += 1;
  }

  const newUserDrafts = fresh.filter((draft) => draft.role === "user");
  const totalOf = (key: "typedLength" | "ownLength"): number =>
    newUserDrafts.reduce((total, draft) => total + draft[key], 0);
  const lines = [
    ...context.map((draft) => ({ draft, isContext: true })),
    ...fresh.map((draft) => ({ draft, isContext: false })),
  ].map(({ draft: { typedLength, ownLength, ...line }, isContext }, index) => ({
    ...line,
    ref: `m${index + 1}`,
    isContext,
  }));

  return {
    lines: fresh.length > 0 ? lines : [],
    coveredThrough,
    hasMore: coveredGroups < groups.length,
    newUserChars: totalOf("ownLength"),
    hasEnoughUserText: totalOf("typedLength") >= MIN_NEW_USER_CHARS,
  };
};
