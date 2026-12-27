import type { IntegrationAction } from "@/server/db/schema";
import { getIntegrationProvider } from "@/server/modules/integrations/catalog";
import {
  ACTION_TTL_MS,
  MAX_ACTION_SUMMARY_CHARS,
} from "@/server/modules/integrations/integration-config";
import {
  IntegrationError,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import {
  callMcpTool,
  callMcpToolAsUser,
  type PromptAnswer,
  type UserCallOutcome,
} from "@/server/modules/integrations/mcp-client";
import {
  askUser,
  decideAction,
  finishAction,
  getActionOfUser,
} from "@/server/modules/integrations/queries/actions";
import { getConnectionOfUser } from "@/server/modules/integrations/queries/connections";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";
import {
  isDenialChoice,
  promptIdOf,
} from "@/server/modules/integrations/service-prompt";
import {
  cutText,
  toResultText,
} from "@/server/modules/integrations/tool-result";

export type ActionDecision = "approve" | "deny";

/** A choice that is not one of the question's. */
export class InvalidChoiceError extends Error {
  constructor() {
    super("The action has no such choice");
    this.name = "InvalidChoiceError";
  }
}

const sendChange = async (
  action: IntegrationAction,
  answer: PromptAnswer | null
): Promise<UserCallOutcome> => {
  const connection = await getConnectionOfUser(action.userId, action.provider);
  // Null, or another row: the service was disconnected or connected anew.
  if (!connection || connection.id !== action.connectionId) {
    throw new IntegrationError("not_connected");
  }
  const { asksForApproval } = getIntegrationProvider(action.provider);

  return await runOnConnection(connection, undefined, async (target) =>
    asksForApproval
      ? await callMcpToolAsUser(
          target,
          action.toolName,
          action.toolArguments,
          answer
        )
      : {
          kind: "result",
          result: await callMcpTool(
            target,
            action.toolName,
            action.toolArguments
          ),
        }
  );
};

/** Runs an approved change once, with the arguments the user saw. */
const runAction = async (
  action: IntegrationAction,
  answer: PromptAnswer | null
): Promise<void> => {
  try {
    const outcome = await sendChange(action, answer);
    if (outcome.kind === "asks") {
      const { prompt } = outcome;
      await (prompt.kind === "choice"
        ? askUser(action.id, prompt, new Date(Date.now() + ACTION_TTL_MS))
        : finishAction(action.id, "failed", null, prompt));

      return;
    }
    const { isError, text } = toResultText(outcome.result);
    await finishAction(
      action.id,
      isError ? "failed" : "succeeded",
      cutText(text, MAX_ACTION_SUMMARY_CHARS)
    );
  } catch (error) {
    const { code } = toIntegrationError(error);
    // After a timeout or a lost connection the change may have been made.
    const isUnknown = code === "timeout" || code === "unavailable";
    await finishAction(action.id, isUnknown ? "unknown" : "failed", null);
  }
};

/**
 * The user's answer to a proposed change. Returns the action as it is after
 * it, or null when the user has no such action. An action that was already
 * decided or has expired is returned unchanged: nothing runs twice.
 *
 * An action may also wait for the user's choice on the service's own question.
 * An approval then needs that choice and the id of the question it was made
 * for; without them, or for an older question, nothing is sent and the answer
 * shows the question as it is now.
 *
 * A choice that denies is not sent: the service keeps nothing of the first
 * call here, so sending it would mean calling the tool again, and the service
 * might make the change without asking.
 */
export const decideIntegrationAction = async ({
  userId,
  actionId,
  decision,
  choice,
  promptId,
}: {
  userId: string;
  actionId: string;
  decision: ActionDecision;
  choice?: string;
  promptId?: string;
}): Promise<IntegrationAction | null> => {
  const current = await getActionOfUser(userId, actionId);
  if (current?.status !== "pending") {
    return current;
  }
  const question =
    current.servicePrompt?.kind === "choice" ? current.servicePrompt : null;
  let answer: PromptAnswer | null = null;
  if (decision === "approve") {
    if (
      choice !== undefined &&
      !question?.choices.some(({ value }) => value === choice)
    ) {
      throw new InvalidChoiceError();
    }
    if (question) {
      if (choice === undefined || promptId !== promptIdOf(question)) {
        return current;
      }
      answer = { choice, promptId };
    }
  }

  const isDenied =
    decision === "deny" || (answer !== null && isDenialChoice(answer.choice));
  const decided = await decideAction({
    userId,
    actionId,
    status: isDenied ? "denied" : "running",
  });
  if (decided && !isDenied) {
    await runAction(decided, answer);
  }

  return await getActionOfUser(userId, actionId);
};
