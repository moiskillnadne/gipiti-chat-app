/**
 * The human name of a usage debit's model. Apart from `usage-debit-kind.ts` so
 * that the chat handlers, which write debits, do not load the picker's lists.
 */
import { GATEWAY_MODEL_IDS } from "@/lib/ai/gateway-model-ids";
import { type ChatModel, chatModels } from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";

const MODEL_BY_ID = new Map(chatModels.map((model) => [model.id, model]));
const PICKABLE_MODEL_IDS = new Set(pickableChatModels.map((model) => model.id));

/**
 * The registry entry behind each gateway id. Of the short ids that share one,
 * a model the picker offers wins, else the first written.
 */
const buildModelByGatewayId = (): Map<string, ChatModel> => {
  const byGatewayId = new Map<string, ChatModel>();
  for (const [shortId, gatewayId] of Object.entries(GATEWAY_MODEL_IDS)) {
    const model = MODEL_BY_ID.get(shortId);
    const current = byGatewayId.get(gatewayId);
    const isBetter =
      !current ||
      (!PICKABLE_MODEL_IDS.has(current.id) && PICKABLE_MODEL_IDS.has(shortId));
    if (model && isBetter) {
      byGatewayId.set(gatewayId, model);
    }
  }

  return byGatewayId;
};

const MODEL_BY_GATEWAY_ID = buildModelByGatewayId();

/**
 * The human name of a debit's model. A debit carries the app's short id or the
 * gateway's id (text chats). `resolveText` translates the registry's name key
 * (`modelList` namespace). An unknown id is shown as it is.
 */
export const modelDisplayName = (
  modelId: string,
  resolveText: (key: string) => string
): string => {
  const model = MODEL_BY_ID.get(modelId) ?? MODEL_BY_GATEWAY_ID.get(modelId);

  return model ? resolveText(model.name) : modelId;
};
