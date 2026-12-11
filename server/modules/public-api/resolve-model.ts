import { GATEWAY_MODEL_IDS } from "@/lib/ai/gateway-model-ids";
import {
  type ChatModel,
  chatModelIds,
  type ModelProvider,
} from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import type {
  GatewayCatalog,
  GatewayReasoningOption,
} from "@/server/integrations/ai-gateway/parse-catalog";
import {
  getModelPricing,
  type ModelPricing,
} from "@/server/modules/public-api/model-pricing";

/** A model the public API serves. */
export type PublicModel = {
  /** The app's short id (`sonnet-5.5`), the one `/models` lists. */
  id: string;
  /** The gateway's id (`anthropic/claude-sonnet-5.5`), the one forwarded. */
  gatewayId: string;
  /** The registry's translation key of the display name. */
  nameKey: string;
  provider: ModelProvider | null;
  /** The catalog's context window in tokens, null when it states none. */
  contextWindowTokens: number | null;
  /** The catalog's output limit in tokens, null when it states none. */
  maxOutputTokens: number | null;
  /** The catalog's `supported_parameters`, empty when it states none. */
  supportedParameters: string[];
  /** The catalog's `reasoning_options`, empty when it states none. */
  reasoningOptions: GatewayReasoningOption[];
  pricing: ModelPricing;
};

/**
 * Text chat models only: the ones the picker offers (visible in the UI and
 * entitled), minus image and video generation, which the paid endpoints do
 * not serve.
 */
const isTextChatModel = (model: ChatModel): boolean =>
  !(model.capabilities?.imageGeneration || model.capabilities?.videoGeneration);

const hasGatewayId = (
  shortId: string
): shortId is keyof typeof GATEWAY_MODEL_IDS =>
  Object.hasOwn(GATEWAY_MODEL_IDS, shortId);

/**
 * The models the public API offers, in the registry's order: a text chat
 * model the picker shows, with an entry in the gateway id map and input and
 * output prices in the catalog. A model without a catalog price is never
 * offered.
 */
export const listPublicModels = (catalog: GatewayCatalog): PublicModel[] =>
  pickableChatModels.filter(isTextChatModel).flatMap((model) => {
    if (!hasGatewayId(model.id)) {
      return [];
    }
    const gatewayId = GATEWAY_MODEL_IDS[model.id];
    const entry = catalog.get(gatewayId);
    const pricing = entry ? getModelPricing(entry) : null;
    if (!pricing) {
      return [];
    }

    return [
      {
        id: model.id,
        gatewayId,
        nameKey: model.name,
        provider: model.provider ?? null,
        contextWindowTokens: entry?.contextWindowTokens ?? null,
        maxOutputTokens: entry?.maxOutputTokens ?? null,
        supportedParameters: entry?.supportedParameters ?? [],
        reasoningOptions: entry?.reasoningOptions ?? [],
        pricing,
      },
    ];
  });

/**
 * The model for an id a client sent: the short id or the gateway id of a
 * listed model; null for anything else (hidden, image, unpriced, unknown).
 */
export const resolvePublicModel = (
  requestedId: string,
  catalog: GatewayCatalog
): PublicModel | null =>
  listPublicModels(catalog).find(
    (model) => model.id === requestedId || model.gatewayId === requestedId
  ) ?? null;

const gatewayModelIds: ReadonlySet<string> = new Set(
  Object.values(GATEWAY_MODEL_IDS)
);

/**
 * True for an id the app itself knows (a registry model of any kind, or a
 * gateway id it maps) that `resolvePublicModel` does not offer: an image or
 * video model, a hidden one, one without a catalog price. The API answers
 * "not supported" for it, and "not found" for an id nobody knows.
 */
export const isKnownButNotOffered = (requestedId: string): boolean =>
  chatModelIds.includes(requestedId) || gatewayModelIds.has(requestedId);
