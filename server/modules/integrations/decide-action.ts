import type { IntegrationAction } from "@/server/db/schema";
import { getIntegrationProvider } from "@/server/modules/integrations/catalog";
import { logChangeNotMade } from "@/server/modules/integrations/failure-log";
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
import { promptIdOf } from "@/server/modules/integrations/service-prompt";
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

  return await runOnConnection(
    connection,
    { operation: "call", toolName: action.toolName },
    undefined,
    async (target) =>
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
      if (prompt.kind === "choice") {
        await askUser(action.id, prompt, new Date(Date.now() + ACTION_TTL_MS));

        return;
      }
      await finishAction(action.id, "failed", null, prompt);
      logChangeNotMade({
        ...action,
        status: "failed",
        code: "unsupported_question",
      });

      return;
    }
    const { isError, text } = toResultText(outcome.result);
    await finishAction(
      action.id,
      isError ? "failed" : "succeeded",
      cutText(text, MAX_ACTION_SUMMARY_CHARS)
    );
    if (isError) {
      logChangeNotMade({
        ...action,
        status: "failed",
        code: "answered_error",
      });
    }
  } catch (error) {
    const { code } = toIntegrationError(error);
    // After a timeout or a lost connection the change may have been made.
    const isUnknown = code === "timeout" || code === "unavailable";
    const status = isUnknown ? "unknown" : "failed";
    logChangeNotMade({ ...action, status, code });
    await finishAction(action.id, status, null);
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
 * The question's refusals are not among its choices: declining is ours, and
 * sends nothing. The service keeps nothing of the first call here, so telling
 * it would mean calling the tool again, and it might make the change unasked.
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
    // An answer to an older question is not looked at.
    if (question && promptId !== promptIdOf(question)) {
      return current;
    }
    if (
      choice !== undefined &&
      !question?.choices.some(({ value }) => value === choice)
    ) {
      throw new InvalidChoiceError();
    }
    if (question) {
      if (choice === undefined || promptId === undefined) {
        return current;
      }
      answer = { choice, promptId };
    }
  }

  const decided = await decideAction({
    userId,
    actionId,
    status: decision === "approve" ? "running" : "denied",
    servicePrompt: current.servicePrompt,
  });
  if (decided && decision === "approve") {
    await runAction(decided, answer);
  }

  return await getActionOfUser(userId, actionId);
};
