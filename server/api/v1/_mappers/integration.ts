import type {
  IntegrationActionDto,
  IntegrationDto,
} from "@/server/api/v1/_schemas/integration";
import type { IntegrationAction } from "@/server/db/schema";
import { resolveActionState } from "@/server/modules/integrations/action-view";
import { getIntegrationProvider } from "@/server/modules/integrations/catalog";
import type { IntegrationView } from "@/server/modules/integrations/list-integrations";

export const toIntegrationDto = ({
  provider,
  name,
  connection,
}: IntegrationView): IntegrationDto => ({
  provider,
  name,
  status: connection?.status ?? "not_connected",
  accountLabel: connection?.accountLabel ?? null,
  connectedAt: connection?.createdAt.toISOString() ?? null,
});

export const toIntegrationActionDto = (
  action: IntegrationAction
): IntegrationActionDto => ({
  id: action.id,
  provider: action.provider,
  serviceName: getIntegrationProvider(action.provider).name,
  toolName: action.toolName,
  arguments: action.toolArguments,
  ...(action.targetLabels ? { targetLabels: action.targetLabels } : {}),
  state: resolveActionState(action),
  createdAt: action.createdAt.toISOString(),
  expiresAt: action.expiresAt.toISOString(),
});
