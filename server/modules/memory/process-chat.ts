import type { ChatMemoryState } from "@/server/db/schema";
import type { MemoryPassLimit } from "@/server/http/rate-limit";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { applyOperations } from "@/server/modules/memory/apply-operations";
import type { ClaimedMemory } from "@/server/modules/memory/claim-memories";
import type {
  ExtractMemoryInput,
  ExtractMemoryResult,
} from "@/server/modules/memory/extract-memory";
import { MemoryExtractionError } from "@/server/modules/memory/extraction-error";
import {
  countOperations,
  countReasons,
  describeError,
  logPass,
  type PassReport,
} from "@/server/modules/memory/log-pass";
import {
  LIMITER_RETRY_MS,
  MODEL_CALL_TIMEOUT_MS,
  RETRY_DELAYS_MS,
} from "@/server/modules/memory/memory-config";
import {
  memoryOfChat,
  scopeNameOf,
} from "@/server/modules/memory/memory-of-chat";
import { rescheduleChat } from "@/server/modules/memory/queries/chat-memory-states";
import { listFacts } from "@/server/modules/memory/queries/list-facts";
import { loadPassMessages } from "@/server/modules/memory/queries/load-pass-messages";
import { getMemoryById } from "@/server/modules/memory/queries/memories";
import { selectTranscript } from "@/server/modules/memory/select-transcript";
import { splitLostFacts } from "@/server/modules/memory/split-lost-facts";
import { joinInstructions } from "@/server/modules/projects/instructions";
import { getProjectById } from "@/server/modules/projects/queries/get-project-by-id";

/** Outcomes of a write that lost a paid answer: they count as attempts. */
const WASTED_OUTCOMES: ReadonlySet<PassReport["outcome"]> = new Set([
  "lease_lost",
  "mark_moved",
  "source_gone",
  "conflict",
]);

export type PassDeps = {
  /** Counts one model pass of the user against the daily limit. */
  checkPassLimit: (userId: string) => Promise<MemoryPassLimit>;
  extract: (input: ExtractMemoryInput) => Promise<ExtractMemoryResult>;
};

export type DueChat = ChatMemoryState & { dueAt: Date };

type ChatPassInput = {
  claim: ClaimedMemory;
  state: DueChat;
  /** The deadline of the whole run. */
  abortSignal: AbortSignal;
};

type Result = Omit<PassReport, "scope" | "memoryId" | "chatId" | "durationMs">;

/** What a pass read, known before anything that can fail after it. */
type ReadCounts = Pick<PassReport, "newUserChars" | "shownFacts">;

const latest = (...times: (Date | null)[]): Date | null =>
  times.reduce(
    (newest, time) => (time && !(newest && newest > time) ? time : newest),
    null
  );

/** Backs off 10, 20, 40, 80 minutes; the fifth failure waits for a message. */
const recordFailure = async ({
  claim,
  state,
}: ChatPassInput): Promise<void> => {
  const delay = RETRY_DELAYS_MS[state.attempts];
  await rescheduleChat({
    state,
    leaseToken: claim.leaseToken,
    dueAt: delay ? new Date(Date.now() + delay) : null,
    attempts: state.attempts + 1,
  });
};

const runChatPass = async (
  { claim, state, abortSignal }: ChatPassInput,
  deps: PassDeps,
  onRead: (counts: ReadCounts) => void
): Promise<Result> => {
  const giveUp = () =>
    rescheduleChat({
      state,
      leaseToken: claim.leaseToken,
      dueAt: null,
      attempts: 0,
    });
  const [memory, chat] = await Promise.all([
    getMemoryById(claim.id),
    getChatById({ id: state.chatId }),
  ]);
  const scope = chat ? memoryOfChat(chat) : null;
  const project = claim.projectId
    ? await getProjectById({ id: claim.projectId })
    : null;
  const isOfThisMemory =
    scope?.userId === claim.userId && scope.projectId === claim.projectId;
  if (!(memory && chat && isOfThisMemory && project !== undefined)) {
    await giveUp();
    return { outcome: "moved" };
  }

  // Nothing written inside a project reaches the account memory, not even as
  // context: it reads a chat only from when the chat last left one.
  const readFrom = latest(
    state.readFrom,
    memory.readFrom,
    claim.projectId ? null : chat.projectLeftAt
  );
  const [{ messages, hasMoreRows }, facts] = await Promise.all([
    loadPassMessages({
      chatId: state.chatId,
      processedThrough: state.processedThrough,
      readFrom,
    }),
    listFacts(claim.id, state.chatId),
  ]);
  // An answer may restate the project even after the move (finished late,
  // regenerated, "sum up what we decided"): the account memory reads none of
  // the assistant's lines in a chat that has been in a project.
  const hasLeftProject = !claim.projectId && chat.projectLeftAt !== null;
  const transcript = selectTranscript({
    messages: hasLeftProject
      ? messages.filter((message) => message.role !== "assistant")
      : messages,
    processedThrough: state.processedThrough,
    readFrom,
  });
  const hasMore = transcript.hasMore || hasMoreRows;
  const { shown, lost, hasRewrittenSource } = splitLostFacts(
    facts,
    transcript,
    hasMore
  );
  onRead({
    newUserChars: transcript.newUserChars,
    shownFacts: shown.length,
  });
  const write = {
    claim,
    memoryReadFrom: memory.readFrom,
    memoryEditedAt: memory.editedAt,
    shownFacts: shown,
    projectLeftAt: chat.projectLeftAt,
    chatId: state.chatId,
    processedThrough: state.processedThrough,
    dueAt: state.dueAt,
    coveredThrough: transcript.coveredThrough,
    hasMore,
    lostFacts: lost,
  };
  const removedBy = (outcome: PassReport["outcome"]) =>
    outcome === "applied" && { removedLostSource: lost.length };

  if (!(hasRewrittenSource || transcript.hasEnoughUserText)) {
    const markStatus = await applyOperations({
      ...write,
      operations: [],
      sources: new Map(),
    });
    return {
      outcome: markStatus === "applied" ? "skipped" : markStatus,
      ...removedBy(markStatus),
    };
  }

  const limit = await deps.checkPassLimit(claim.userId);
  if (limit.status !== "allowed") {
    await rescheduleChat({
      state,
      leaseToken: claim.leaseToken,
      dueAt: new Date(
        limit.status === "limited"
          ? limit.resetAt
          : Date.now() + LIMITER_RETRY_MS
      ),
      attempts: state.attempts,
    });
    return {
      outcome: limit.status === "limited" ? "limited" : "limiter_unavailable",
    };
  }

  const { accepted, rejected, usage, costUsd } = await deps.extract({
    ...(project
      ? {
          scope: "project",
          projectName: project.name,
          projectInstructions: joinInstructions(project.contextEntries) || null,
        }
      : { scope: "account" }),
    facts: shown,
    lines: transcript.lines,
    abortSignal: AbortSignal.any([
      abortSignal,
      AbortSignal.timeout(MODEL_CALL_TIMEOUT_MS),
    ]),
  });
  let written = accepted;
  const status = await applyOperations({
    ...write,
    onUserWrite: (operations) => {
      written = [...operations];
    },
    operations: accepted,
    sources: new Map(
      transcript.lines
        .filter((line) => !line.isContext)
        .map((line) => [line.messageId, line.createdAt])
    ),
  });
  if (status === "moved" || status === "disabled") {
    await giveUp();
  }
  if (WASTED_OUTCOMES.has(status)) {
    await recordFailure({ claim, state, abortSignal });
  }

  return {
    outcome: status,
    ...(status === "applied" && countOperations(written)),
    ...removedBy(status),
    rejected: countReasons(rejected),
    ...usage,
    costUsd,
  };
};

/** One due chat of a claimed memory, with one log line. Never throws. */
export const processChat = async (
  input: ChatPassInput,
  deps: PassDeps
): Promise<void> => {
  const startedAt = Date.now();
  let read: ReadCounts = {};
  const report = (result: Result): void =>
    logPass({
      scope: scopeNameOf(input.claim),
      memoryId: input.claim.id,
      chatId: input.state.chatId,
      durationMs: Date.now() - startedAt,
      ...read,
      ...result,
    });

  try {
    report(
      await runChatPass(input, deps, (counts) => {
        read = counts;
      })
    );
  } catch (error) {
    // Our own deadline is no fault of the chat: it stays due.
    if (input.abortSignal.aborted) {
      report({ outcome: "deadline" });
      return;
    }
    const unreadable =
      error instanceof MemoryExtractionError ? error : undefined;
    report({
      outcome: unreadable ? "model_failed" : "failed",
      ...describeError(error),
      ...(unreadable && {
        finishReason: unreadable.finishReason,
        ...unreadable.usage,
        costUsd: unreadable.costUsd,
      }),
    });
    try {
      await recordFailure(input);
    } catch (writeError) {
      console.error(
        "[memory] could not record a failed pass",
        JSON.stringify({
          memoryId: input.claim.id,
          ...describeError(writeError),
        })
      );
    }
  }
};
