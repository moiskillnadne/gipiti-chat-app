import { DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import { getTranslations } from "@/lib/i18n/translate";
import { toModelListDto } from "@/server/api/v1/_mappers/model";
import { v1 } from "@/server/api/v1/implementer";

/** Where the registry's `name` and `description` keys are translated. */
const MODEL_TEXT_NAMESPACE = "modelList";

export const modelsRouter = {
  list: v1.models.list.handler(async () =>
    toModelListDto({
      models: pickableChatModels,
      defaultModelId: DEFAULT_CHAT_MODEL,
      resolveText: await getTranslations(MODEL_TEXT_NAMESPACE),
    })
  ),
};
