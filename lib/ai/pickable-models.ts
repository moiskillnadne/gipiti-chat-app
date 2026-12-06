import { entitlementsByUserType } from "@/lib/ai/entitlements";
import type { ChatModel } from "@/lib/ai/models";
import { uiVisibleChatModels } from "@/lib/ai/models";

const entitledModelIds = new Set(
  entitlementsByUserType.regular.availableChatModelIds
);

/**
 * The models the picker offers: visible in the UI and in the list every
 * account gets. Shared by the web model context and `GET /models`, so the two
 * cannot drift apart.
 */
export const pickableChatModels: ChatModel[] = uiVisibleChatModels.filter(
  (model) => entitledModelIds.has(model.id)
);
