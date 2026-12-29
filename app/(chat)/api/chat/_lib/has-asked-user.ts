import { ASK_USER_TOOL_NAME } from "@/lib/chat/ask-user";

type StepsWithResults = {
  steps: readonly { toolResults: readonly { toolName: string }[] }[];
};

/**
 * Stop condition of a text turn: the last step showed the user a question card.
 * `toolResults` holds successful calls only (a refused input is a `tool-error`),
 * so the model gets another step to fix a bad call.
 */
export const hasAskedUser = ({ steps }: StepsWithResults): boolean =>
  steps
    .at(-1)
    ?.toolResults.some((result) => result.toolName === ASK_USER_TOOL_NAME) ??
  false;
