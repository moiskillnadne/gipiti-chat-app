import { and, eq, inArray } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  chat,
  chatMemoryState,
  memory,
  memoryFact,
  message,
  project,
} from "@/server/db/schema";
import type { ClaimedMemory } from "@/server/modules/memory/claim-memories";
import { MAX_FACTS_PER_PROJECT } from "@/server/modules/memory/memory-config";
import type { MemoryFact } from "@/server/modules/memory/memory-fact";
import { memoryOfChat } from "@/server/modules/memory/memory-of-chat";
import { listFacts } from "@/server/modules/memory/queries/list-facts";
import {
  type AcceptedOperation,
  toComparableFact,
} from "@/server/modules/memory/validate-operations";
import {
  type LostFact,
  withoutUsersChanges,
} from "@/server/modules/memory/without-user-changes";

export type ApplyStatus =
  | "applied"
  | "lease_lost"
  | "disabled"
  | "moved"
  | "mark_moved"
  | "source_gone"
  | "conflict";

export type ApplyInput = {
  claim: ClaimedMemory;
  /** `Memory.read_from` as the pass read it. */
  memoryReadFrom: Date | null;
  /** `Memory.edited_at` as the pass read it, before it read the facts. */
  memoryEditedAt: Date | null;
  /** The facts the model was shown. */
  shownFacts: readonly MemoryFact[];
  /** What is written instead, when the user wrote during the pass. */
  onUserWrite?: (operations: readonly AcceptedOperation[]) => void;
  /** `Chat.project_left_at` as the pass read it. */
  projectLeftAt: Date | null;
  chatId: string;
  /** The state as the pass read it. */
  processedThrough: Date | null;
  dueAt: Date;
  coveredThrough: Date | null;
  /** More of the chat is waiting: it stays due at once. */
  hasMore: boolean;
  operations: readonly AcceptedOperation[];
  /** Facts of this chat to delete: their source is gone or written anew. */
  lostFacts: readonly LostFact[];
  /** The new messages the model saw: id to `createdAt`. */
  sources: ReadonlyMap<string, Date>;
};

const isSameTime = (first: Date | null, second: Date | null): boolean =>
  first?.getTime() === second?.getTime();

/** True when a message the model read has been deleted or written anew. */
const isSourceGone = async (
  { chatId, sources }: ApplyInput,
  tx: DatabaseExecutor
): Promise<boolean> => {
  const rows = await tx
    .select({ id: message.id, createdAt: message.createdAt })
    .from(message)
    .where(
      and(eq(message.chatId, chatId), inArray(message.id, [...sources.keys()]))
    )
    .for("share");

  return (
    rows.length !== sources.size ||
    rows.some((row) => !isSameTime(row.createdAt, sources.get(row.id) ?? null))
  );
};

/**
 * Whether the changes still fit the facts as they are now: what is to be
 * deleted has still lost its source the same way, and the rest of the changes
 * fit what stays.
 */
const isConflicting = async (
  { claim, chatId, operations, lostFacts }: ApplyInput,
  tx: DatabaseExecutor
): Promise<boolean> => {
  const current = await listFacts(claim.id, chatId, tx);
  const lostNow = new Map(current.map((fact) => [fact.id, fact.lostSource]));
  if (lostFacts.some((fact) => lostNow.get(fact.id) !== fact.lostSource)) {
    return true;
  }
  const lostIds = new Set(lostFacts.map((fact) => fact.id));
  const facts = current.filter((fact) => !lostIds.has(fact.id));
  const texts = new Map(
    facts.map((fact) => [fact.id, toComparableFact(fact.text)])
  );
  const changeable = new Set(
    facts.filter((fact) => fact.origin === "chat").map((fact) => fact.id)
  );

  const written: string[] = [];
  for (const operation of operations) {
    if (operation.op !== "add") {
      if (!changeable.has(operation.factId)) {
        return true;
      }
      texts.delete(operation.factId);
    }
    if (operation.op !== "remove") {
      written.push(toComparableFact(operation.text));
    }
  }

  const known = new Set(texts.values());
  for (const text of written) {
    if (known.has(text)) {
      return true;
    }
    known.add(text);
  }
  const hasAdditions = operations.some(({ op }) => op === "add");
  return hasAdditions && texts.size + written.length > MAX_FACTS_PER_PROJECT;
};

/**
 * Locks the facts to change, and says when it could not get them all. The
 * deletion of another chat unlinks its facts in an order of its own, so waiting
 * for one while holding another could deadlock with it.
 */
const isFactBusy = async (
  { operations, lostFacts }: ApplyInput,
  tx: DatabaseExecutor
): Promise<boolean> => {
  const factIds = [
    ...lostFacts.map(({ id }) => id),
    ...operations.flatMap((operation) =>
      operation.op === "add" ? [] : [operation.factId]
    ),
  ];
  if (factIds.length === 0) {
    return false;
  }
  const locked = await tx
    .select({ id: memoryFact.id })
    .from(memoryFact)
    .where(inArray(memoryFact.id, factIds))
    .for("update", { skipLocked: true });

  return locked.length < new Set(factIds).size;
};

const writeFacts = async (
  { claim, chatId, operations, lostFacts }: ApplyInput,
  tx: DatabaseExecutor
): Promise<void> => {
  const now = new Date();
  if (lostFacts.length > 0) {
    await tx.delete(memoryFact).where(
      inArray(
        memoryFact.id,
        lostFacts.map((fact) => fact.id)
      )
    );
  }
  for (const operation of operations) {
    if (operation.op === "add") {
      await tx.insert(memoryFact).values({
        memoryId: claim.id,
        text: operation.text,
        kind: operation.kind,
        origin: "chat",
        sourceChatId: chatId,
        sourceMessageId: operation.sourceMessageId,
        createdAt: now,
        updatedAt: now,
      });
    } else if (operation.op === "update") {
      await tx
        .update(memoryFact)
        .set({
          text: operation.text,
          sourceChatId: chatId,
          sourceMessageId: operation.sourceMessageId,
          updatedAt: now,
        })
        .where(eq(memoryFact.id, operation.factId));
    } else {
      await tx.delete(memoryFact).where(eq(memoryFact.id, operation.factId));
    }
  }
};

/**
 * Writes the facts of a pass and its mark together, or nothing.
 *
 * Lock order: the project, the memory, the chat, then facts and the state.
 * The project comes first because its deletion reaches its chats before its
 * memory. Chat deletion, message deletion and `moveChat` lock the chat before
 * anything here that they touch. The memory and the chat are locked
 * `NO KEY UPDATE`: a new state row takes a key share on both, one at a time.
 */
export const applyOperations = (input: ApplyInput): Promise<ApplyStatus> =>
  db.transaction(async (tx): Promise<ApplyStatus> => {
    const { claim, chatId } = input;
    if (claim.projectId) {
      const [owner] = await tx
        .select({ id: project.id })
        .from(project)
        .where(eq(project.id, claim.projectId))
        .for("share");
      if (!owner) {
        return "moved";
      }
    }
    const [locked] = await tx
      .select()
      .from(memory)
      .where(eq(memory.id, claim.id))
      .for("no key update");
    if (
      !locked?.leaseUntil ||
      locked.leaseToken !== claim.leaseToken ||
      locked.leaseUntil <= new Date()
    ) {
      return "lease_lost";
    }
    if (!locked.isEnabled) {
      return "disabled";
    }

    const [current] = await tx
      .select({
        userId: chat.userId,
        projectId: chat.projectId,
        projectLeftAt: chat.projectLeftAt,
      })
      .from(chat)
      .where(eq(chat.id, chatId))
      .for("no key update");
    const scope = current ? memoryOfChat(current) : null;
    if (
      !current ||
      scope?.userId !== claim.userId ||
      scope.projectId !== claim.projectId
    ) {
      return "moved";
    }

    const isStateRow = and(
      eq(chatMemoryState.chatId, chatId),
      eq(chatMemoryState.memoryId, claim.id)
    );
    const [state] = await tx
      .select()
      .from(chatMemoryState)
      .where(isStateRow)
      .for("no key update");
    if (
      !(
        state &&
        isSameTime(state.processedThrough, input.processedThrough) &&
        isSameTime(locked.readFrom, input.memoryReadFrom) &&
        // The chat may have been in a project and out again meanwhile.
        (claim.projectId !== null ||
          isSameTime(current.projectLeftAt, input.projectLeftAt))
      )
    ) {
      return "mark_moved";
    }

    let changes = input;
    if (!isSameTime(locked.editedAt, input.memoryEditedAt)) {
      const factsNow = await listFacts(claim.id, chatId, tx);
      const left = withoutUsersChanges({ ...input, current: factsNow });
      input.onUserWrite?.(left.operations);
      changes = { ...input, ...left };
    }
    const hasChanges = changes.operations.length + changes.lostFacts.length > 0;
    if (hasChanges) {
      // Only what the model proposed rests on the messages it read.
      if (changes.operations.length > 0 && (await isSourceGone(changes, tx))) {
        return "source_gone";
      }
      if (
        (await isConflicting(changes, tx)) ||
        (await isFactBusy(changes, tx))
      ) {
        return "conflict";
      }
      await writeFacts(changes, tx);
    }

    const hasNewMessage = !isSameTime(state.dueAt, input.dueAt);
    await tx
      .update(chatMemoryState)
      .set({
        processedThrough: input.coveredThrough ?? state.processedThrough,
        ...(!hasNewMessage && {
          dueAt: input.hasMore ? new Date() : null,
          attempts: 0,
        }),
      })
      .where(isStateRow);

    return "applied";
  });
