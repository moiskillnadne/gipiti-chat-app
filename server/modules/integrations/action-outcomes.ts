import { formatToolName } from "@/lib/messages/format-tool-name";
import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";
import type { IntegrationAction } from "@/server/db/schema";
import {
  type ActionState,
  resolveActionState,
} from "@/server/modules/integrations/action-view";
import { getIntegrationProvider } from "@/server/modules/integrations/catalog";
import { ACTION_RUN_LIMIT_MS } from "@/server/modules/integrations/integration-config";

/**
 * How the model learns what became of the changes it proposed. The user answers
 * the card after the reply is over, so the news goes where it happened in time:
 * into the next user message, after the reply that said "waiting". Put into the
 * tool result instead, it stands before that reply, and the model takes the
 * older "waiting" for the current state.
 *
 * Only what the model reads changes, never what is stored or shown. Each text
 * is constant for its action, so the prompt cache still fits.
 */

const OUTCOMES: Record<Exclude<ActionState, "pending" | "running">, string> = {
  succeeded: "approved and done.",
  failed: "approved, but the service did not do it.",
  denied: "declined by the user, not done.",
  expired: "not answered in time, not done.",
  unknown:
    "approved, but it is not known whether it was done. Check in the service before proposing it again.",
};

const NOTE_HEAD =
  "[GIPITI, not written by the user: what became of the confirmation cards after your earlier reply.";
const NOTE_TAIL =
  "Saying then that it was waiting for confirmation was right at that time: do not correct it or apologise for it.]";

type Part = ChatMessage["parts"][number];

type Outcome = {
  /** Where the proposing reply is in the chat. */
  index: number;
  /** When the state became true. */
  since: Date;
  line: string;
};

/**
 * The service's answer stays inside the result of the call: it is other
 * people's text and must never read as the user's words.
 */
const withAnswer = (
  part: Part,
  actions: ReadonlyMap<string, IntegrationAction>
): Part => {
  const actionId = getProposedActionId(part);
  const answer = actionId ? actions.get(actionId)?.resultSummary : null;
  if (
    !answer ||
    part.type !== "tool-callIntegrationTool" ||
    part.state !== "output-available"
  ) {
    return part;
  }

  // The stored result of the call with one field more, which its type lacks.
  return {
    ...part,
    output: { ...(part.output as object), answerAfterConfirmation: answer },
  } as unknown as Part;
};

/**
 * When the outcome became known. A message sent before that, while the change
 * was still running, gets nothing, then or later.
 */
const knownSince = (action: IntegrationAction): Date => {
  const { finishedAt, decidedAt, expiresAt, status } = action;
  if (finishedAt) {
    return finishedAt;
  }
  // Cut off by the platform: "unknown" from the run limit on.
  if (status === "running" && decidedAt) {
    return new Date(decidedAt.getTime() + ACTION_RUN_LIMIT_MS);
  }

  return decidedAt ?? expiresAt;
};

const outcomeOf = (
  action: IntegrationAction,
  index: number,
  now: Date
): Outcome | null => {
  const state = resolveActionState(action, now);
  if (state === "pending" || state === "running") {
    return null;
  }
  const { name } = getIntegrationProvider(action.provider);

  return {
    index,
    since: knownSince(action),
    line: `${name} · ${formatToolName(action.toolName)}: ${OUTCOMES[state]}`,
  };
};

/** Stored times of messages have whole seconds. */
const toSeconds = (date: Date): number => Math.floor(date.getTime() / 1000);

/** A message without a time is the one being sent now. */
const isSentSince = ({ metadata }: ChatMessage, since: Date): boolean =>
  !metadata?.createdAt ||
  toSeconds(new Date(metadata.createdAt)) >= toSeconds(since);

/**
 * The first user message after the reply that was sent once the state was true.
 * None, when an older message is being answered again: then that last one.
 * Null when no user message follows the reply at all.
 */
const findTarget = (
  messages: readonly ChatMessage[],
  { index, since }: Outcome
): number | null => {
  const later = messages
    .map((message, position) => ({ message, position }))
    .filter(
      ({ message, position }) => position > index && message.role === "user"
    );
  const target =
    later.find(({ message }) => isSentSince(message, since)) ?? later.at(-1);

  return target?.position ?? null;
};

const buildNote = (lines: readonly string[]): Part => ({
  type: "text",
  text: [NOTE_HEAD, ...lines, NOTE_TAIL].join("\n"),
});

/** Messages with the outcomes of their actions, as the model is to read them. */
export const addActionOutcomes = (
  messages: ChatMessage[],
  actions: ReadonlyMap<string, IntegrationAction>,
  now = new Date()
): ChatMessage[] => {
  const notes = new Map<number | null, string[]>();
  messages.forEach((message, index) => {
    for (const part of message.parts) {
      const actionId = getProposedActionId(part);
      const action = actionId ? actions.get(actionId) : undefined;
      const outcome = action ? outcomeOf(action, index, now) : null;
      if (outcome) {
        const target = findTarget(messages, outcome);
        notes.set(target, [...(notes.get(target) ?? []), outcome.line]);
      }
    }
  });
  if (notes.size === 0) {
    return messages;
  }

  const described = messages.map((message, index) => {
    const lines = notes.get(index);
    const isProposing = message.parts.some(
      (part) => getProposedActionId(part) !== null
    );
    if (!(lines || isProposing)) {
      return message;
    }

    return {
      ...message,
      parts: [
        ...(lines ? [buildNote(lines)] : []),
        ...message.parts.map((part) => withAnswer(part, actions)),
      ],
    };
  });
  const unplaced = notes.get(null);

  // The reply that proposed it is being continued: the note stands after it.
  return unplaced
    ? [
        ...described,
        {
          id: "integration-outcomes",
          role: "user",
          parts: [buildNote(unplaced)],
        },
      ]
    : described;
};
