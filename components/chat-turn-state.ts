import { parseAppendedMessage } from "@/components/chat-reconnect-messages";
import type { ChatMessage, ResumeState } from "@/lib/types";

/** How long one probe may take. */
const PROBE_TIMEOUT_MS = 8000;

/** What the server says about a turn when there is no live stream for it. */
export type ProbeState = ResumeState;

/**
 * - `state`: a turn-state answer. `finished` always carries its answers;
 * - `live`: the first event is not a state: a stream is being replayed;
 * - `failed`: no answer, an error, a timeout, a body that cannot be read.
 */
export type ProbeResult =
  | { kind: "state"; state: ProbeState; appended: ChatMessage[] }
  | { kind: "live" }
  /** A 4xx that asking again cannot change (401, 403, 404, 400...). */
  | { kind: "refused"; status: number }
  | { kind: "failed" };

/** Statuses that no amount of asking again turns into an answer. */
export const isRefusedStatus = (status: number): boolean =>
  status >= 400 && status < 500 && status !== 408 && status !== 429;

/** The answers regenerates of one question have taken off the screen. */
export type RemovedAnswers = {
  questionId: string | null;
  answerIds: string[];
};

export const NO_REMOVED_ANSWERS: RemovedAnswers = {
  questionId: null,
  answerIds: [],
};

/**
 * A regenerate of the same question adds to what is noted: a retry finds the
 * screen already cut, and the old answer is still stored. Another question, or
 * a new send (no question), starts over.
 */
export const noteRemoved = (
  previous: RemovedAnswers,
  questionId: string | null,
  answerIds: readonly string[]
): RemovedAnswers => {
  const isSameQuestion =
    questionId !== null && previous.questionId === questionId;

  return {
    questionId,
    answerIds: isSameQuestion
      ? [...new Set([...previous.answerIds, ...answerIds])]
      : [...answerIds],
  };
};

/**
 * A `finished` whose answers are all among the ones this client removed
 * itself (a regenerate keeps the old answer stored until the new one is saved)
 * is not the new answer: it counts as `pending`.
 */
export const discardStaleAnswers = (
  result: ProbeResult,
  staleAnswerIds: readonly string[]
): ProbeResult => {
  if (
    result.kind === "state" &&
    result.state === "finished" &&
    result.appended.every((answer) => staleAnswerIds.includes(answer.id))
  ) {
    return { kind: "state", state: "pending", appended: [] };
  }
  return result;
};

/** The `data:` payloads of the complete server-sent events in `text`. */
export const readEventData = (text: string): string[] => {
  const events = text.replaceAll("\r\n", "\n").split("\n\n");
  // The last piece is not terminated: the body was cut inside it.
  events.pop();
  return events.flatMap((event) => {
    const dataLines = event
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trimStart());
    return dataLines.length > 0 ? [dataLines.join("\n")] : [];
  });
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStateEvent = (event: string): boolean => {
  const part = parseJson(event);
  return isRecord(part) && part.type === "data-resumeState";
};

const KNOWN_STATES: readonly ProbeState[] = [
  "finished",
  "pending",
  "abandoned",
  "not_stored",
  "outdated",
];

/**
 * Reads a probe's events. A state the client does not know is `pending` (the
 * turn may still be running), and `finished` without a readable answer is
 * `failed`, never an answer.
 */
export const interpretProbe = (events: readonly string[]): ProbeResult => {
  const [first, ...rest] = events;
  if (first === undefined) {
    return { kind: "failed" };
  }
  const firstPart = parseJson(first);
  if (!isRecord(firstPart)) {
    return { kind: "failed" };
  }
  if (firstPart.type !== "data-resumeState") {
    return { kind: "live" };
  }
  const data = firstPart.data;
  if (!(isRecord(data) && typeof data.state === "string")) {
    return { kind: "failed" };
  }
  const state: ProbeState =
    KNOWN_STATES.find((known) => known === data.state) ?? "pending";
  if (state !== "finished") {
    return { kind: "state", state, appended: [] };
  }
  const appended = rest.flatMap((event) => {
    const part = parseJson(event);
    if (isRecord(part) && part.type === "data-appendMessage") {
      const message = parseAppendedMessage(part.data);
      return message ? [message] : [];
    }
    return [];
  });
  return appended.length > 0
    ? { kind: "state", state, appended }
    : { kind: "failed" };
};

export const readProbeBody = async (
  body: ReadableStream<Uint8Array>
): Promise<ProbeResult> => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let received = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        return interpretProbe(readEventData(received));
      }
      received += decoder.decode(value, { stream: true });
      // The first event decides: anything but a state is a live replay, and
      // a replay must not be read here.
      const firstEvent = readEventData(received)[0];
      if (firstEvent !== undefined && !isStateEvent(firstEvent)) {
        return interpretProbe([firstEvent]);
      }
    }
  } finally {
    reader.cancel().catch(() => {
      // Already closed.
    });
  }
};

type ProbeParams = {
  chatId: string;
  /** The user message the turn answers. */
  afterMessageId: string;
  /** Aborts the probe (Stop, cancel, unmount). */
  signal: AbortSignal;
};

/**
 * Asks the server about a turn: a raw GET that reads only the first event
 * (and, for a turn state, the few after it) and never touches `useChat`.
 */
export const probeTurn = async ({
  chatId,
  afterMessageId,
  signal,
}: ProbeParams): Promise<ProbeResult> => {
  // One controller instead of `AbortSignal.any` (Safari 17.4 and later only).
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) {
    return { kind: "failed" };
  }
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(
      `/api/chat/${chatId}/stream?afterMessageId=${encodeURIComponent(afterMessageId)}`,
      { signal: controller.signal }
    );
    if (isRefusedStatus(response.status)) {
      return { kind: "refused", status: response.status };
    }
    if (!(response.ok && response.body)) {
      return { kind: "failed" };
    }
    return await readProbeBody(response.body);
  } catch {
    return { kind: "failed" };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
};
