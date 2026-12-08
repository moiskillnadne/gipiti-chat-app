import { useCallback } from "react";
import type { InlineChatError } from "@/components/chat-error-row";
import {
  describeLoopOutcome,
  type LoopOutcome,
  type ReconnectSource,
} from "@/components/chat-reconnect";
import { useTranslations } from "@/lib/i18n/translate";

const ROW_TEXT_KEYS = {
  no_answer: "chat.noAnswer",
  connection_lost: "chat.connectionLost",
  outdated: "chat.outdated",
  unauthorized: "chat.unauthorized",
  http: "chat.http",
} as const;

type UseLoopSettlementParams = {
  showInlineError: (error: InlineChatError) => void;
  settleSendCheck: (isNotStored: boolean) => void;
  settleTurn: () => void;
};

/** What the screen does when a reconnect loop ends (see `describeLoopOutcome`). */
export const useLoopSettlement = ({
  showInlineError,
  settleSendCheck,
  settleTurn,
}: UseLoopSettlementParams): ((
  outcome: LoopOutcome,
  source: ReconnectSource
) => void) => {
  const tErrors = useTranslations("errors");

  return useCallback(
    (outcome, source) => {
      const plan = describeLoopOutcome(outcome, source);
      // Take the failed send back (or let go of it) before the turn is settled:
      // the settlement reads whether the chat is new again.
      if (source === "send_check") {
        settleSendCheck(plan.shouldTakeSendBack);
      }
      if (plan.row) {
        showInlineError({
          text: tErrors(ROW_TEXT_KEYS[plan.row]),
          // Safe: the server said the turn can no longer be running.
          isRetryable: plan.row === "no_answer",
        });
      }
      if (plan.shouldSettleTurn) {
        settleTurn();
      }
    },
    [settleSendCheck, settleTurn, showInlineError, tErrors]
  );
};
