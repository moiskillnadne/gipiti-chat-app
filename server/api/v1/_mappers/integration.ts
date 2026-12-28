import type {
  IntegrationActionDto,
  IntegrationDto,
} from "@/server/api/v1/_schemas/integration";
import type { IntegrationAction } from "@/server/db/schema";
import { resolveActionState } from "@/server/modules/integrations/action-view";
import {
  getIntegrationProvider,
  isAccessKeptAfterDisconnect,
  isTokenProvider,
} from "@/server/modules/integrations/catalog";
import type { IntegrationView } from "@/server/modules/integrations/list-integrations";
import {
  isLastingChoice,
  promptIdOf,
} from "@/server/modules/integrations/service-prompt";

export const toIntegrationDto = ({
  provider,
  name,
  connection,
}: IntegrationView): IntegrationDto => {
  const entry = getIntegrationProvider(provider);
  const tokenAuth = isTokenProvider(entry) ? entry.auth : null;

  return {
    provider,
    name,
    status: connection?.status ?? "not_connected",
    accountLabel: connection?.accountLabel ?? null,
    connectedAt: connection?.createdAt.toISOString() ?? null,
    connectMethod: tokenAuth ? "token" : "consent",
    tokenPageUrl: tokenAuth?.tokenPageUrl ?? null,
    isAccessKeptAfterDisconnect: isAccessKeptAfterDisconnect(entry),
  };
};

/** The question while it waits, or why a failed action failed. */
const promptFields = (
  { servicePrompt }: IntegrationAction,
  state: string
): Pick<IntegrationActionDto, "servicePrompt" | "failureReason"> => {
  if (servicePrompt?.kind === "choice" && state === "pending") {
    const { message, title, description, choices } = servicePrompt;

    return {
      servicePrompt: {
        id: promptIdOf(servicePrompt),
        message,
        title,
        description,
        choices: choices.map((choice) => ({
          ...choice,
          isLasting: isLastingChoice(choice.value),
        })),
      },
    };
  }

  return servicePrompt?.kind === "unsupported" && state === "failed"
    ? { failureReason: "unsupported_prompt" }
    : {};
};

export const toIntegrationActionDto = (
  action: IntegrationAction
): IntegrationActionDto => ({
  id: action.id,
  provider: action.provider,
  serviceName: getIntegrationProvider(action.provider).name,
  toolName: action.toolName,
  arguments: action.toolArguments,
  ...(action.targetLabels ? { targetLabels: action.targetLabels } : {}),
  ...promptFields(action, resolveActionState(action)),
  state: resolveActionState(action),
  createdAt: action.createdAt.toISOString(),
  expiresAt: action.expiresAt.toISOString(),
});
